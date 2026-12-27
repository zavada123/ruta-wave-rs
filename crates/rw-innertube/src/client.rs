//! Talking to `music.youtube.com` the way its own page does.

use std::fmt::{self, Write as _};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, COOKIE, HeaderMap, HeaderValue, ORIGIN};
use reqwest::{StatusCode, redirect};
use rw_domain::account::{Account, Identities};
use rw_domain::artwork::image_url;
use rw_domain::catalog::{
    BrowseTarget, CountryCode, Entity, EntityKind, HistoryDay, Item, LibraryPage, LibrarySection,
    ListPart, Lyrics, Page, PodcastSection, Query, Rating, Related, SearchPage, Suggestions,
    Target, Token, TrackDetails,
};
use rw_domain::{PageId, PlaylistId, VideoId};
use serde_json::{Value, json};
use sha1::{Digest, Sha1};
use tokio::sync::OnceCell;

use crate::next::{self, Words};
use crate::{account, entity, library, page, search};

const SITE: &str = "https://music.youtube.com";
const CHARTS: &str = "FEmusic_charts";
/// Used until the site's page tells the current one.
const BUILT_IN_VERSION: &str = "1.20261115.14.00";
/// The site's phone app, which alone is told when each line of a song is sung.
const MOBILE_CLIENT: &str = "ANDROID_MUSIC";
const MOBILE_VERSION: &str = "7.27.52";
const MOBILE_USER_AGENT: &str =
    "com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14) gzip";
/// Matches the engine of the app's web view.
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0";
/// Names the brand channel a request is made as.
const PAGE_ID: &str = "x-goog-pageid";
const BODY_LIMIT: usize = 8 * 1024 * 1024;
const PICTURE_LIMIT: usize = 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(20);
/// How often a read is tried. A change is sent once: sent again after a lost answer, it
/// could make a second playlist or flip a choice back.
const ATTEMPTS: u32 = 3;
const RETRY_DELAY: Duration = Duration::from_millis(500);

/// Why a page could not be had. Holds no part of any request or answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Error {
    /// No answer came.
    #[error("YouTube Music could not be reached")]
    Network,
    /// The server refused or failed.
    #[error("YouTube Music answered with status {0}")]
    Status(u16),
    /// The signed-in session was not accepted.
    #[error("the session is no longer accepted")]
    Unauthorized,
    /// The answer was unreasonably large.
    #[error("the answer was too large")]
    TooLarge,
    /// The answer had an unknown shape.
    #[error("the answer could not be read")]
    Unreadable,
    /// Private, deleted or never there.
    #[error("this page is not available")]
    Unavailable,
}

impl Error {
    /// Whether a change that failed this way may still have reached the site.
    #[must_use]
    pub const fn outcome_unknown(self) -> bool {
        matches!(
            self,
            Self::Network | Self::Status(500..=599) | Self::TooLarge | Self::Unreadable
        )
    }
}

/// A cover, as it was sent.
#[derive(Debug)]
pub struct Picture {
    /// The file itself.
    pub bytes: Vec<u8>,
    /// `jpg` or `png`, by what the file is.
    pub extension: &'static str,
}

impl Picture {
    /// `None` for anything but a JPEG or a PNG, whatever the server called it.
    fn new(bytes: Vec<u8>) -> Option<Self> {
        let extension = if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            "jpg"
        } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            "png"
        } else {
            return None;
        };
        Some(Self { bytes, extension })
    }
}

/// The cookies of a signed-in session. Its `Debug` output hides them.
pub struct Credentials {
    cookies: String,
    sapisid: String,
    /// The brand channel acted as; `None` for the personal profile.
    page_id: Option<PageId>,
}

impl Credentials {
    /// Builds them from the cookies the browser would send to the site, or `None` when
    /// they hold no signed-in session.
    #[must_use]
    pub fn from_cookies<'a>(cookies: impl IntoIterator<Item = (&'a str, &'a str)>) -> Option<Self> {
        let mut header = String::new();
        let mut sapisid = None;
        for (name, value) in cookies {
            if name == "SAPISID" && !value.is_empty() {
                sapisid = Some(value.to_owned());
            }
            if !header.is_empty() {
                header.push_str("; ");
            }
            header.push_str(name);
            header.push('=');
            header.push_str(value);
        }
        Some(Self {
            cookies: header,
            sapisid: sapisid?,
            page_id: None,
        })
    }

    /// The same session, acting as a brand channel of the account or, with `None`, as the
    /// personal profile.
    #[must_use]
    pub fn acting_as(mut self, page_id: Option<PageId>) -> Self {
        self.page_id = page_id;
        self
    }
}

impl Credentials {
    /// Whether both are of one sign-in.
    #[must_use]
    pub fn same_session(&self, other: &Self) -> bool {
        self.sapisid == other.sapisid
    }
}

impl fmt::Debug for Credentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Credentials(hidden)")
    }
}

/// What is called with the session the site no longer accepts.
struct Rejected(Box<dyn Fn(&Credentials) + Send + Sync>);

impl fmt::Debug for Rejected {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Rejected")
    }
}

/// The client. One lives as long as the app.
#[derive(Debug)]
pub struct Client {
    http: reqwest::Client,
    language: String,
    region: String,
    version: OnceCell<String>,
    /// How the site recognises a guest between requests.
    visitor: Mutex<Option<String>>,
    rejected: Option<Rejected>,
}

impl Client {
    /// A client that asks for texts in `language` and content of `region`, both two letters.
    ///
    /// # Errors
    ///
    /// Fails when the system's TLS cannot start.
    pub fn new(language: &str, region: &str) -> Result<Self, Error> {
        let http = reqwest::Client::builder()
            .https_only(true)
            // A redirect would carry the cookies wherever it points.
            .redirect(redirect::Policy::none())
            .timeout(TIMEOUT)
            .user_agent(USER_AGENT)
            .build()
            .map_err(|_cause| Error::Network)?;
        Ok(Self {
            http,
            language: language.to_owned(),
            region: region.to_owned(),
            version: OnceCell::new(),
            visitor: Mutex::new(None),
            rejected: None,
        })
    }

    /// Calls `hook` whenever the site refuses a signed-in request as not signed in.
    #[must_use]
    pub fn on_rejected(mut self, hook: impl Fn(&Credentials) + Send + Sync + 'static) -> Self {
        self.rejected = Some(Rejected(Box::new(hook)));
        self
    }

    fn check<T>(&self, answer: &Result<T, Error>, credentials: &Credentials) {
        if let (Err(Error::Unauthorized), Some(Rejected(hook))) = (answer, &self.rejected) {
            hook(credentials);
        }
    }

    /// A cover from one of the picture hosts. No cookies go with the request.
    ///
    /// # Errors
    ///
    /// See [`Error`]; an address elsewhere and a file of another kind are
    /// [`Error::Unavailable`].
    pub async fn picture(&self, address: &str) -> Result<Picture, Error> {
        let address = image_url(address).ok_or(Error::Unavailable)?;
        let mut answer = self
            .http
            .get(address)
            .send()
            .await
            .map_err(|_cause| Error::Network)?;
        if answer.status() != StatusCode::OK {
            return Err(Error::Status(answer.status().as_u16()));
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = answer.chunk().await.map_err(|_cause| Error::Network)? {
            if bytes.len() + chunk.len() > PICTURE_LIMIT {
                return Err(Error::TooLarge);
            }
            bytes.extend_from_slice(&chunk);
        }
        Picture::new(bytes).ok_or(Error::Unavailable)
    }

    /// The profile or channel that the session acts as.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn account(&self, credentials: &Credentials) -> Result<Account, Error> {
        let answer = self
            .post("account/account_menu", json!({}), Some(credentials))
            .await?;
        account::account(&answer).ok_or(Error::Unreadable)
    }

    /// The personal profile and the channels of the account, asked as the personal profile.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn identities(&self, credentials: &Credentials) -> Result<Identities, Error> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_secs());
        let mut headers = headers(Some(credentials), None, now).ok_or(Error::Unauthorized)?;
        headers.remove(PAGE_ID);
        let answer = self
            .http
            .get(format!("{SITE}/getAccountSwitcherEndpoint"))
            .headers(headers)
            .send()
            .await
            .map_err(|_cause| Error::Network)?;
        let answer = accept(answer).await;
        self.check(&answer, credentials);
        Ok(account::identities(&answer?))
    }

    /// A catalogue page. `country` picks whose charts to show; without it the charts
    /// are those of the client's region.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn browse(
        &self,
        target: &BrowseTarget,
        country: Option<&CountryCode>,
        credentials: Option<&Credentials>,
    ) -> Result<Page, Error> {
        let country = country.cloned().or_else(|| {
            (target.browse_id.as_str() == CHARTS)
                .then(|| CountryCode::try_from(self.region.clone()).ok())
                .flatten()
        });
        match self.page(target, country.as_ref(), credentials).await {
            // Not every country has charts; the site then chooses one itself.
            Err(error) if country.is_some() && error != Error::Unauthorized => {
                self.page(target, None, credentials).await
            }
            outcome => outcome,
        }
    }

    async fn page(
        &self,
        target: &BrowseTarget,
        country: Option<&CountryCode>,
        credentials: Option<&Credentials>,
    ) -> Result<Page, Error> {
        let mut body = json!({ "browseId": target.browse_id.as_str() });
        insert(&mut body, "params", target.params.as_ref());
        if let Some(country) = country {
            insert_value(
                &mut body,
                "formData",
                json!({ "selectedValues": [country.as_str()] }),
            );
        }
        let answer = self.post("browse", body, credentials).await?;
        // A private or missing page is a normal answer without contents.
        page::page(&answer).ok_or(Error::Unavailable)
    }

    /// The next part of a catalogue page.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn browse_more(
        &self,
        token: &Token,
        credentials: Option<&Credentials>,
    ) -> Result<Page, Error> {
        let body = json!({ "continuation": token.as_str() });
        let answer = self.post("browse", body, credentials).await?;
        page::page(&answer).ok_or(Error::Unreadable)
    }

    /// Search results, optionally filtered.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn search(
        &self,
        query: &Query,
        filter: Option<&Token>,
        credentials: Option<&Credentials>,
    ) -> Result<SearchPage, Error> {
        let mut body = json!({ "query": query.as_str() });
        insert(&mut body, "params", filter);
        let answer = self.post("search", body, credentials).await?;
        search::search(&answer).ok_or(Error::Unreadable)
    }

    /// What to offer for `input`; without one, the searches the account remembers.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn suggestions(
        &self,
        input: Option<&Query>,
        credentials: Option<&Credentials>,
    ) -> Result<Suggestions, Error> {
        let body = json!({ "input": input.map_or("", Query::as_str) });
        let answer = self
            .post("music/get_search_suggestions", body, credentials)
            .await?;
        Ok(search::suggestions(&answer))
    }

    /// Has the account forget a search it offered.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unreadable` when the site does not say it is done.
    pub async fn forget_search(
        &self,
        token: &Token,
        credentials: &Credentials,
    ) -> Result<(), Error> {
        self.feedback(std::slice::from_ref(token), credentials)
            .await
    }

    /// Says what the account thinks of a track.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn rate(
        &self,
        video_id: &VideoId,
        rating: Rating,
        credentials: &Credentials,
    ) -> Result<(), Error> {
        let endpoint = match rating {
            Rating::Like => "like/like",
            Rating::Dislike => "like/dislike",
            Rating::Indifferent => "like/removelike",
        };
        let body = json!({ "target": { "videoId": video_id.as_str() } });
        self.change(endpoint, body, credentials).await?;
        Ok(())
    }

    /// What the account listened to, newest first.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn history(&self, credentials: &Credentials) -> Result<Vec<HistoryDay>, Error> {
        let body = json!({ "browseId": "FEmusic_history" });
        let answer = self.post("browse", body, Some(credentials)).await?;
        library::history(&answer).ok_or(Error::Unreadable)
    }

    /// Takes listens out of the history.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unreadable` when the site does not say it is done.
    pub async fn remove_from_history(
        &self,
        tokens: &[Token],
        credentials: &Credentials,
    ) -> Result<(), Error> {
        self.feedback(tokens, credentials).await
    }

    /// Sends what the site's own menus send to change what it remembers.
    async fn feedback(&self, tokens: &[Token], credentials: &Credentials) -> Result<(), Error> {
        let tokens: Vec<&str> = tokens.iter().map(Token::as_str).collect();
        let body = json!({ "feedbackTokens": tokens });
        let answer = self.change("feedback", body, credentials).await?;
        let done = answer
            .get("feedbackResponses")
            .and_then(Value::as_array)
            .is_some_and(|all| {
                !all.is_empty()
                    && all
                        .iter()
                        .all(|one| one.get("isProcessed").and_then(Value::as_bool) == Some(true))
            });
        done.then_some(()).ok_or(Error::Unreadable)
    }

    /// The next part of a filtered list of results.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn search_more(
        &self,
        token: &Token,
        credentials: Option<&Credentials>,
    ) -> Result<SearchPage, Error> {
        let body = json!({ "continuation": token.as_str() });
        let answer = self.post("search", body, credentials).await?;
        search::search(&answer).ok_or(Error::Unreadable)
    }

    /// The page of an album, an artist, a playlist or a podcast show.
    ///
    /// # Errors
    ///
    /// See [`Error`]. [`Error::Unavailable`] when there is no such page.
    pub async fn entity(
        &self,
        target: &BrowseTarget,
        credentials: Option<&Credentials>,
    ) -> Result<Entity, Error> {
        let parse = match EntityKind::of(target).ok_or(Error::Unavailable)? {
            EntityKind::Album => entity::album,
            EntityKind::Artist => entity::artist,
            EntityKind::Playlist => entity::playlist,
            EntityKind::Podcast => entity::podcast,
        };
        let mut body = json!({ "browseId": target.browse_id.as_str() });
        insert(&mut body, "params", target.params.as_ref());
        let answer = self.post("browse", body, credentials).await?;
        // A private or missing page is a normal answer without contents.
        if answer.get("contents").is_none() {
            return Err(Error::Unavailable);
        }
        parse(&answer).ok_or(Error::Unreadable)
    }

    /// The next rows of a playlist.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn more_tracks(
        &self,
        token: &Token,
        credentials: Option<&Credentials>,
    ) -> Result<ListPart, Error> {
        let body = json!({ "continuation": token.as_str() });
        let answer = self.post("browse", body, credentials).await?;
        entity::more_tracks(&answer).ok_or(Error::Unreadable)
    }

    /// The next episodes of a podcast show.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn more_episodes(
        &self,
        token: &Token,
        credentials: Option<&Credentials>,
    ) -> Result<ListPart, Error> {
        let body = json!({ "continuation": token.as_str() });
        let answer = self.post("browse", body, credentials).await?;
        entity::more_episodes(&answer).ok_or(Error::Unreadable)
    }

    /// The first track of a playlist, mix or album, for starting it.
    ///
    /// # Errors
    ///
    /// See [`Error`]. [`Error::Unavailable`] when the list has no track to play.
    pub async fn first_track(
        &self,
        playlist: &PlaylistId,
        params: Option<&Token>,
        credentials: Option<&Credentials>,
    ) -> Result<VideoId, Error> {
        let mut body = json!({ "playlistId": playlist.as_str() });
        insert(&mut body, "params", params);
        let answer = self.post("next", body, credentials).await?;
        next::first_track(&answer).ok_or(Error::Unavailable)
    }

    /// The tracks a list would put in the queue, for adding them to the one that plays.
    ///
    /// # Errors
    ///
    /// See [`Error`]. A list with nothing to play is [`Error::Unavailable`].
    pub async fn queue_tracks(
        &self,
        playlist: &PlaylistId,
        credentials: Option<&Credentials>,
    ) -> Result<Vec<VideoId>, Error> {
        let body = json!({ "playlistId": playlist.as_str() });
        let answer = self.post("music/get_queue", body, credentials).await?;
        let tracks = next::queued_tracks(&answer);
        if tracks.is_empty() {
            return Err(Error::Unavailable);
        }
        Ok(tracks)
    }

    /// What the site tells beside a track: where the queue came from, its radios, and where
    /// its words and related music are.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn track_details(
        &self,
        video: &VideoId,
        playlist: Option<&PlaylistId>,
        credentials: Option<&Credentials>,
    ) -> Result<TrackDetails, Error> {
        let mut body = json!({ "videoId": video.as_str() });
        if let Some(playlist) = playlist {
            insert_value(&mut body, "playlistId", Value::from(playlist.as_str()));
        }
        let answer = self.post("next", body, credentials).await?;
        next::details(&answer).ok_or(Error::Unreadable)
    }

    /// The words of a song, from the page its details name.
    ///
    /// # Errors
    ///
    /// See [`Error`]. Times that cannot be had are left out, not an error.
    pub async fn lyrics(
        &self,
        target: &BrowseTarget,
        credentials: Option<&Credentials>,
    ) -> Result<Lyrics, Error> {
        let body = json!({ "browseId": target.browse_id.as_str() });
        let plain = self.post("browse", body.clone(), credentials);
        // Asked as a guest whoever is signed in, so the session goes to the web client only.
        let timed = self.post_mobile("browse", body);
        let (plain, timed) = tokio::join!(plain, timed);
        let timed = timed.ok().and_then(|answer| next::timed_lyrics(&answer));
        match plain.and_then(|answer| next::plain_lyrics(&answer).ok_or(Error::Unreadable)) {
            Ok(Words::Some(plain)) => Ok(Lyrics {
                plain: Some(plain),
                timed,
            }),
            Ok(Words::None) => Ok(Lyrics { plain: None, timed }),
            // The timed words are enough to show.
            Err(_) if timed.is_some() => Ok(Lyrics { plain: None, timed }),
            Err(error) => Err(error),
        }
    }

    /// What is related to a track, from the page its details name.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn related(
        &self,
        target: &BrowseTarget,
        credentials: Option<&Credentials>,
    ) -> Result<Related, Error> {
        let body = json!({ "browseId": target.browse_id.as_str() });
        let answer = self.post("browse", body, credentials).await?;
        next::related(&answer).ok_or(Error::Unreadable)
    }

    /// The playlists for the side of the window. Without a side menu of its own the account
    /// still has them in its library.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn sidebar_playlists(&self, credentials: &Credentials) -> Result<Vec<Item>, Error> {
        let answer = self.post("guide", json!({}), Some(credentials)).await?;
        let playlists = library::guide(&answer);
        if !playlists.is_empty() {
            return Ok(playlists);
        }
        let page = self
            .library(LibrarySection::Playlists, None, credentials)
            .await?;
        Ok(page
            .items
            .into_iter()
            .filter(|item| matches!(item.target, Target::Playlist { .. }))
            .collect())
    }

    /// A part of the library; `sort` asks for one of the orders it offers.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn library(
        &self,
        section: LibrarySection,
        sort: Option<&Token>,
        credentials: &Credentials,
    ) -> Result<LibraryPage, Error> {
        let body = match sort {
            Some(token) => json!({ "continuation": token.as_str() }),
            None => json!({ "browseId": section_id(section) }),
        };
        let answer = self.post("browse", body, Some(credentials)).await?;
        library::library(&answer).ok_or(Error::Unreadable)
    }

    /// The next rows of a part of the library.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn library_more(
        &self,
        token: &Token,
        credentials: &Credentials,
    ) -> Result<LibraryPage, Error> {
        let body = json!({ "continuation": token.as_str() });
        let answer = self.post("browse", body, Some(credentials)).await?;
        library::more(&answer).ok_or(Error::Unreadable)
    }

    /// One part of the podcasts page.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn podcasts(
        &self,
        section: PodcastSection,
        credentials: &Credentials,
    ) -> Result<LibraryPage, Error> {
        let (browse_id, params) = podcast_page(section);
        let mut body = json!({ "browseId": browse_id });
        if let Some(params) = params {
            insert_value(&mut body, "params", json!(params));
        }
        let answer = self.post("browse", body, Some(credentials)).await?;
        if answer.get("contents").is_none() {
            return Err(Error::Unavailable);
        }
        library::podcasts(section, &answer).ok_or(Error::Unreadable)
    }

    /// The next rows of one part of the podcasts page.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn podcasts_more(
        &self,
        section: PodcastSection,
        token: &Token,
        credentials: &Credentials,
    ) -> Result<LibraryPage, Error> {
        let body = json!({ "continuation": token.as_str() });
        let answer = self.post("browse", body, Some(credentials)).await?;
        library::more_podcasts(section, &answer).ok_or(Error::Unreadable)
    }

    /// Forgets the guest identity, so nothing of one session follows into the next.
    pub fn forget(&self) {
        *self.visitor.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }

    async fn version(&self) -> &str {
        self.version
            .get_or_init(|| async {
                self.fetch_version()
                    .await
                    .unwrap_or_else(|| BUILT_IN_VERSION.to_owned())
            })
            .await
    }

    async fn fetch_version(&self) -> Option<String> {
        let response = self.http.get(SITE).send().await.ok()?;
        let body = read_limited(response).await.ok()?;
        client_version(&String::from_utf8_lossy(&body))
    }

    async fn post(
        &self,
        endpoint: &str,
        body: Value,
        credentials: Option<&Credentials>,
    ) -> Result<Value, Error> {
        self.ask(endpoint, body, credentials, ATTEMPTS).await
    }

    /// Asks the site to change something of the account's. Never sent again.
    pub(crate) async fn change(
        &self,
        endpoint: &str,
        body: Value,
        credentials: &Credentials,
    ) -> Result<Value, Error> {
        self.ask(endpoint, body, Some(credentials), 1).await
    }

    async fn ask(
        &self,
        endpoint: &str,
        mut body: Value,
        credentials: Option<&Credentials>,
        attempts: u32,
    ) -> Result<Value, Error> {
        let version = self.version().await.to_owned();
        insert_value(
            &mut body,
            "context",
            json!({ "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": version,
                "hl": self.language,
                "gl": self.region,
            }}),
        );
        let visitor = self
            .visitor
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_secs());
        let headers = headers(credentials, visitor.as_deref(), now).ok_or(Error::Unauthorized)?;
        let answer = self.send(endpoint, &headers, &body, attempts).await;
        if let Some(credentials) = credentials {
            self.check(&answer, credentials);
        }
        let answer = answer?;
        if credentials.is_none() {
            self.remember_visitor(&answer);
        }
        Ok(answer)
    }

    /// Asks as the phone app, with no cookies and no guest identity.
    async fn post_mobile(&self, endpoint: &str, mut body: Value) -> Result<Value, Error> {
        insert_value(
            &mut body,
            "context",
            json!({ "client": {
                "clientName": MOBILE_CLIENT,
                "clientVersion": MOBILE_VERSION,
                "hl": self.language,
                "gl": self.region,
            }}),
        );
        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(
            reqwest::header::USER_AGENT,
            HeaderValue::from_static(MOBILE_USER_AGENT),
        );
        self.send(endpoint, &headers, &body, ATTEMPTS).await
    }

    async fn send(
        &self,
        endpoint: &str,
        headers: &HeaderMap,
        body: &Value,
        attempts: u32,
    ) -> Result<Value, Error> {
        let url = format!("{SITE}/youtubei/v1/{endpoint}?prettyPrint=false");
        let payload = body.to_string();
        let mut attempt = 1;
        loop {
            let request = self
                .http
                .post(&url)
                .headers(headers.clone())
                .body(payload.clone());
            let outcome = match request.send().await {
                Ok(response) => accept(response).await,
                Err(_) => Err(Error::Network),
            };
            match outcome {
                Err(Error::Network | Error::Status(500..=599)) if attempt < attempts => {
                    tokio::time::sleep(RETRY_DELAY * attempt).await;
                    attempt += 1;
                }
                outcome => break outcome,
            }
        }
    }

    fn remember_visitor(&self, answer: &Value) {
        let Some(visitor) = answer
            .pointer("/responseContext/visitorData")
            .and_then(Value::as_str)
            .filter(|visitor| is_visitor(visitor))
        else {
            return;
        };
        *self.visitor.lock().unwrap_or_else(PoisonError::into_inner) = Some(visitor.to_owned());
    }
}

/// The page behind a part of the library.
const fn section_id(section: LibrarySection) -> &'static str {
    match section {
        LibrarySection::Playlists => "FEmusic_liked_playlists",
        LibrarySection::Songs => "FEmusic_liked_videos",
        LibrarySection::Albums => "FEmusic_liked_albums",
        LibrarySection::Artists => "FEmusic_library_corpus_track_artists",
        LibrarySection::Subscriptions => "FEmusic_library_corpus_artists",
    }
}

/// The page a part of the podcasts is read from.
fn podcast_page(section: PodcastSection) -> (&'static str, Option<&'static str>) {
    match section {
        PodcastSection::Shows => ("FEmusic_library_non_music_audio_list", None),
        PodcastSection::Episodes => ("VLSE", None),
        PodcastSection::Channels => (
            "FEmusic_library_non_music_audio_channels_list",
            Some("ggMCCAQ%3D"),
        ),
    }
}

fn insert(body: &mut Value, key: &str, token: Option<&Token>) {
    if let Some(token) = token {
        insert_value(body, key, Value::from(token.as_str()));
    }
}

fn insert_value(body: &mut Value, key: &str, value: Value) {
    if let Some(object) = body.as_object_mut() {
        object.insert(key.to_owned(), value);
    }
}

async fn accept(response: reqwest::Response) -> Result<Value, Error> {
    match response.status() {
        status if status.is_success() => {
            let body = read_limited(response).await?;
            // Some answers of the site start with a line that keeps them from running as a script.
            let json = body.strip_prefix(b")]}'").unwrap_or(&body);
            serde_json::from_slice(json).map_err(|_cause| Error::Unreadable)
        }
        StatusCode::UNAUTHORIZED => Err(Error::Unauthorized),
        status => Err(Error::Status(status.as_u16())),
    }
}

async fn read_limited(mut response: reqwest::Response) -> Result<Vec<u8>, Error> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_cause| Error::Network)? {
        if body.len() + chunk.len() > BODY_LIMIT {
            return Err(Error::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// `None` when a cookie holds characters no header may carry.
fn headers(
    credentials: Option<&Credentials>,
    visitor: Option<&str>,
    now: u64,
) -> Option<HeaderMap> {
    let mut headers = HeaderMap::new();
    headers.insert(ORIGIN, HeaderValue::from_static(SITE));
    headers.insert("X-Origin", HeaderValue::from_static(SITE));
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    if let Some(session) = credentials {
        let mut cookies = HeaderValue::from_str(&session.cookies).ok()?;
        cookies.set_sensitive(true);
        headers.insert(COOKIE, cookies);
        let mut proof = HeaderValue::from_str(&sapisid_hash(&session.sapisid, now)).ok()?;
        proof.set_sensitive(true);
        headers.insert(AUTHORIZATION, proof);
        headers.insert("X-Goog-AuthUser", HeaderValue::from_static("0"));
        if let Some(page_id) = &session.page_id {
            headers.insert(PAGE_ID, HeaderValue::from_str(page_id.as_str()).ok()?);
        }
    } else if let Some(visitor) = visitor {
        headers.insert("X-Goog-Visitor-Id", HeaderValue::from_str(visitor).ok()?);
    }
    Some(headers)
}

/// The proof the site asks for next to the cookies: a hash over the time and one of them.
fn sapisid_hash(sapisid: &str, now: u64) -> String {
    let digest = Sha1::digest(format!("{now} {sapisid} {SITE}"));
    let mut proof = format!("SAPISIDHASH {now}_");
    for byte in digest {
        // Writing into a String cannot fail.
        let _ = write!(proof, "{byte:02x}");
    }
    proof
}

fn is_visitor(text: &str) -> bool {
    (1..=512).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_%=".contains(&byte))
}

/// The client version the site's own page runs.
fn client_version(page: &str) -> Option<String> {
    let (_, rest) = page.split_once("\"INNERTUBE_CLIENT_VERSION\":\"")?;
    let (version, _) = rest.split_once('"')?;
    let digits = |part: Option<&str>, length: Option<usize>| {
        part.is_some_and(|part| {
            !part.is_empty()
                && length.is_none_or(|length| part.len() == length)
                && part.bytes().all(|byte| byte.is_ascii_digit())
        })
    };
    let mut parts = version.split('.');
    let shaped = version.len() <= 32
        && digits(parts.next(), None)
        && digits(parts.next(), Some(8))
        && digits(parts.next(), Some(2))
        && digits(parts.next(), Some(2))
        && parts.next().is_none();
    shaped.then(|| version.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_session_proof_matches_the_known_recipe() {
        // sha1("1700000000 abc https://music.youtube.com")
        assert_eq!(
            sapisid_hash("abc", 1_700_000_000),
            "SAPISIDHASH 1700000000_2f3ec011e870f3fbd0238c090c2062c208cead32"
        );
    }

    #[test]
    fn a_session_needs_its_cookie_and_hides_it() {
        assert!(Credentials::from_cookies([("SID", "x")]).is_none());
        let session = Credentials::from_cookies([("SID", "x"), ("SAPISID", "secret")]).unwrap();
        assert_eq!(session.cookies, "SID=x; SAPISID=secret");
        assert!(!format!("{session:?}").contains("secret"));
    }

    #[test]
    fn a_cover_is_what_its_bytes_say() {
        let jpeg = Picture::new(vec![0xFF, 0xD8, 0xFF, 0xE0]).unwrap();
        assert_eq!(jpeg.extension, "jpg");
        let png = Picture::new(b"\x89PNG\r\n\x1a\nrest".to_vec()).unwrap();
        assert_eq!(png.extension, "png");
        assert!(Picture::new(b"<html>".to_vec()).is_none());
        assert!(Picture::new(Vec::new()).is_none());
    }

    #[test]
    fn a_channel_is_named_in_the_request() {
        let session = Credentials::from_cookies([("SAPISID", "secret")]).unwrap();
        let personal = headers(Some(&session), None, 0).unwrap();
        assert!(!personal.contains_key(PAGE_ID));
        let session = session.acting_as(Some("123".parse().unwrap()));
        let channel = headers(Some(&session), None, 0).unwrap();
        assert_eq!(channel.get(PAGE_ID).unwrap(), "123");
    }

    #[test]
    fn a_guest_sends_no_cookies() {
        let headers = headers(None, Some("Cgt2aXNpdG9y"), 0).unwrap();
        assert!(!headers.contains_key(COOKIE));
        assert!(!headers.contains_key(AUTHORIZATION));
        assert_eq!(headers.get("X-Goog-Visitor-Id").unwrap(), "Cgt2aXNpdG9y");
    }

    #[test]
    fn reads_the_version_from_the_page() {
        let page = r#"x"INNERTUBE_CLIENT_VERSION":"1.20261201.03.00","y""#;
        assert_eq!(client_version(page).as_deref(), Some("1.20261201.03.00"));
        for bad in [
            "",
            r#""INNERTUBE_CLIENT_VERSION":"1.2026.03.00""#,
            r#""INNERTUBE_CLIENT_VERSION":"1.20261201.03.00.<script>""#,
        ] {
            assert_eq!(client_version(bad), None, "{bad}");
        }
    }
}
