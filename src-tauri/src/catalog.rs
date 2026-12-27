//! Browsing and searching, as the signed-in person or as a guest.

use rw_domain::catalog::{
    BrowseTarget, CountryCode, Entity, HistoryDay, Item, LibraryPage, LibrarySection, ListPart,
    Lyrics, Page, PodcastSection, Query, Rating, Related, SearchPage, Suggestions, Token,
    TrackDetails,
};
use rw_domain::{PlaylistId, VideoId};
use rw_innertube::{Client, Credentials, Error};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager};

use crate::{auth, diary, player};

/// Used when Windows names no region.
const DEFAULT_REGION: &str = "UA";

/// The client the app uses for as long as it runs. Titles and the site's own texts come in
/// `language`, that of the interface.
pub(crate) fn client(language: &str) -> Result<Client, Error> {
    let region = sys_locale::get_locale().and_then(|locale| region_of(&locale));
    Client::new(language, region.as_deref().unwrap_or(DEFAULT_REGION))
}

/// "UA" out of "uk-UA".
fn region_of(locale: &str) -> Option<String> {
    locale
        .split(['-', '_', '.'])
        .skip(1)
        .find(|part| part.len() == 2 && part.bytes().all(|byte| byte.is_ascii_uppercase()))
        .map(str::to_owned)
}

/// Why something could not be shown.
#[derive(Debug, Clone, Copy, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Failure {
    /// `YouTube Music` could not be reached or refused to answer.
    Network,
    /// Private, deleted or never there.
    Unavailable,
    /// The sign-in is no longer accepted.
    SessionEnded,
    /// Too much was asked for in a short while.
    RateLimited,
    /// The answer, or the app itself, was not as expected.
    Unexpected,
}

impl From<Error> for Failure {
    fn from(error: Error) -> Self {
        // A page that is gone is not a fault.
        if error != Error::Unavailable {
            diary::note(format_args!("request: {error}"));
        }
        match error {
            Error::Status(429) => Self::RateLimited,
            Error::Network | Error::Status(_) => Self::Network,
            Error::Unavailable => Self::Unavailable,
            Error::Unauthorized => Self::SessionEnded,
            Error::TooLarge | Error::Unreadable => Self::Unexpected,
        }
    }
}

/// A catalogue page, or why there is none.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PageReply {
    /// The page.
    Loaded {
        /// What it holds.
        page: Box<Page>,
    },
    /// No page.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// Search results, or why there are none.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum SearchReply {
    /// The results.
    Loaded {
        /// What was found.
        page: Box<SearchPage>,
    },
    /// No results.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// The page of an album, an artist, a playlist or a show, or why there is none.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum EntityReply {
    /// The page.
    Loaded {
        /// What it holds.
        entity: Entity,
    },
    /// No page.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// Which list to continue.
#[derive(Debug, Clone, Copy, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ListKind {
    /// The tracks of a playlist.
    Tracks,
    /// The episodes of a show.
    Episodes,
}

/// The next rows of a list, or why there are none.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ListReply {
    /// The rows.
    Loaded {
        /// They, and where to go on.
        part: ListPart,
    },
    /// No rows.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// The playlists at the side of the window, or why they are not known.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PlaylistsReply {
    /// They are.
    Loaded {
        /// In the site's order.
        playlists: Vec<Item>,
    },
    /// They are not.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// A part of the library, or why it cannot be shown.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum LibraryReply {
    /// The part.
    Loaded {
        /// What it holds.
        page: Box<LibraryPage>,
    },
    /// Nothing.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// The listening history, or why it cannot be shown.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum HistoryReply {
    /// The history, which may be empty.
    Loaded {
        /// Newest first.
        days: Vec<HistoryDay>,
    },
    /// Nothing.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// What surrounds a track on the player page, or why it is not known.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum DetailsReply {
    /// It is known.
    Loaded {
        /// Where it plays from and what else there is.
        details: Box<TrackDetails>,
    },
    /// It is not.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// The words of a track, or why there are none to show.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum LyricsReply {
    /// The words, which may turn out to be none.
    Loaded {
        /// Them.
        lyrics: Box<Lyrics>,
    },
    /// They could not be asked for.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// Music like a track, or why there is none to show.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum RelatedReply {
    /// The shelves, which may turn out to be none.
    Loaded {
        /// Them.
        related: Box<Related>,
    },
    /// They could not be asked for.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// What the search field offers, or why it offers nothing.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum SuggestReply {
    /// The offer.
    Loaded {
        /// Past searches, words and results.
        suggestions: Box<Suggestions>,
    },
    /// No offer.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// Whether something on the account was changed.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ChangeReply {
    /// It was.
    Done,
    /// It was not.
    Failed {
        /// Why.
        reason: Failure,
    },
}

impl From<Result<Suggestions, Failure>> for SuggestReply {
    fn from(outcome: Result<Suggestions, Failure>) -> Self {
        match outcome {
            Ok(suggestions) => Self::Loaded {
                suggestions: Box::new(suggestions),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<TrackDetails, Failure>> for DetailsReply {
    fn from(outcome: Result<TrackDetails, Failure>) -> Self {
        match outcome {
            Ok(details) => Self::Loaded {
                details: Box::new(details),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<Lyrics, Failure>> for LyricsReply {
    fn from(outcome: Result<Lyrics, Failure>) -> Self {
        match outcome {
            Ok(lyrics) => Self::Loaded {
                lyrics: Box::new(lyrics),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<Related, Failure>> for RelatedReply {
    fn from(outcome: Result<Related, Failure>) -> Self {
        match outcome {
            Ok(related) => Self::Loaded {
                related: Box::new(related),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<Vec<Item>, Failure>> for PlaylistsReply {
    fn from(outcome: Result<Vec<Item>, Failure>) -> Self {
        match outcome {
            Ok(playlists) => Self::Loaded { playlists },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<LibraryPage, Failure>> for LibraryReply {
    fn from(outcome: Result<LibraryPage, Failure>) -> Self {
        match outcome {
            Ok(page) => Self::Loaded {
                page: Box::new(page),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<Vec<HistoryDay>, Failure>> for HistoryReply {
    fn from(outcome: Result<Vec<HistoryDay>, Failure>) -> Self {
        match outcome {
            Ok(days) => Self::Loaded { days },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<(), Failure>> for ChangeReply {
    fn from(outcome: Result<(), Failure>) -> Self {
        match outcome {
            Ok(()) => Self::Done,
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<Entity, Failure>> for EntityReply {
    fn from(outcome: Result<Entity, Failure>) -> Self {
        match outcome {
            Ok(entity) => Self::Loaded { entity },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<ListPart, Failure>> for ListReply {
    fn from(outcome: Result<ListPart, Failure>) -> Self {
        match outcome {
            Ok(part) => Self::Loaded { part },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<Page, Failure>> for PageReply {
    fn from(outcome: Result<Page, Failure>) -> Self {
        match outcome {
            Ok(page) => Self::Loaded {
                page: Box::new(page),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<SearchPage, Failure>> for SearchReply {
    fn from(outcome: Result<SearchPage, Failure>) -> Self {
        match outcome {
            Ok(page) => Self::Loaded {
                page: Box::new(page),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

/// Shows a page; `country` picks whose charts.
#[tauri::command]
pub(crate) async fn browse(
    app: AppHandle,
    target: BrowseTarget,
    country: Option<CountryCode>,
) -> PageReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client
            .browse(&target, country.as_ref(), session.as_ref())
            .await?)
    }
    .await
    .into()
}

/// The next part of a page.
#[tauri::command]
pub(crate) async fn browse_more(app: AppHandle, token: Token) -> PageReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.browse_more(&token, session.as_ref()).await?)
    }
    .await
    .into()
}

/// Shows the page of an album, an artist, a playlist or a show.
#[tauri::command]
pub(crate) async fn entity(app: AppHandle, target: BrowseTarget) -> EntityReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.entity(&target, session.as_ref()).await?)
    }
    .await
    .into()
}

/// The next rows of a long list.
#[tauri::command]
pub(crate) async fn list_more(app: AppHandle, list: ListKind, token: Token) -> ListReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        let part = match list {
            ListKind::Tracks => client.more_tracks(&token, session.as_ref()).await,
            ListKind::Episodes => client.more_episodes(&token, session.as_ref()).await,
        };
        Ok(part?)
    }
    .await
    .into()
}

/// Searches, optionally with a filter.
#[tauri::command]
pub(crate) async fn search(app: AppHandle, query: Query, filter: Option<Token>) -> SearchReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client
            .search(&query, filter.as_ref(), session.as_ref())
            .await?)
    }
    .await
    .into()
}

/// The next part of filtered search results.
#[tauri::command]
pub(crate) async fn search_more(app: AppHandle, token: Token) -> SearchReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.search_more(&token, session.as_ref()).await?)
    }
    .await
    .into()
}

/// What surrounds a track of the queue it plays in.
#[tauri::command]
pub(crate) async fn track_details(
    app: AppHandle,
    video_id: VideoId,
    playlist_id: Option<PlaylistId>,
) -> DetailsReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        let details = client
            .track_details(&video_id, playlist_id.as_ref(), session.as_ref())
            .await?;
        // A disliked track that has just come up is moved past.
        if let Some(rating) = details.rating {
            player::known_rating(&app, &video_id, rating);
        }
        Ok(details)
    }
    .await
    .into()
}

/// The words behind a track's lyrics tab.
#[tauri::command]
pub(crate) async fn lyrics(app: AppHandle, target: BrowseTarget) -> LyricsReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.lyrics(&target, session.as_ref()).await?)
    }
    .await
    .into()
}

/// The shelves behind a track's related tab.
#[tauri::command]
pub(crate) async fn related(app: AppHandle, target: BrowseTarget) -> RelatedReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.related(&target, session.as_ref()).await?)
    }
    .await
    .into()
}

/// What to offer for what is typed; without it, the searches the account remembers.
#[tauri::command]
pub(crate) async fn suggestions(app: AppHandle, input: Option<Query>) -> SuggestReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        // A guest has no searches remembered, so there is nothing to ask for.
        if input.is_none() && session.is_none() {
            return Ok(Suggestions::default());
        }
        Ok(client.suggestions(input.as_ref(), session.as_ref()).await?)
    }
    .await
    .into()
}

/// Has the account forget a past search.
#[tauri::command]
pub(crate) async fn forget_search(app: AppHandle, token: Token) -> ChangeReply {
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client.forget_search(&token, &session).await?)
    }
    .await;
    outcome.into()
}

/// The stored session; the library is nothing without one.
pub(crate) fn session(app: &AppHandle) -> Result<Credentials, Failure> {
    auth::credentials(app)
        .map_err(|_cause| Failure::Unexpected)?
        .ok_or(Failure::SessionEnded)
}

/// The playlists for the side of the window.
#[tauri::command]
pub(crate) async fn sidebar_playlists(app: AppHandle) -> PlaylistsReply {
    let client = app.state::<Client>();
    async {
        let session = session(&app)?;
        Ok(client.sidebar_playlists(&session).await?)
    }
    .await
    .into()
}

/// A part of the library; `sort` asks for one of the orders it offers.
#[tauri::command]
pub(crate) async fn library(
    app: AppHandle,
    section: LibrarySection,
    sort: Option<Token>,
) -> LibraryReply {
    let client = app.state::<Client>();
    async {
        let session = session(&app)?;
        Ok(client.library(section, sort.as_ref(), &session).await?)
    }
    .await
    .into()
}

/// The next rows of a part of the library.
#[tauri::command]
pub(crate) async fn library_more(app: AppHandle, token: Token) -> LibraryReply {
    let client = app.state::<Client>();
    async {
        let session = session(&app)?;
        Ok(client.library_more(&token, &session).await?)
    }
    .await
    .into()
}

/// One part of the podcasts page.
#[tauri::command]
pub(crate) async fn podcasts(app: AppHandle, section: PodcastSection) -> LibraryReply {
    let client = app.state::<Client>();
    async {
        let session = session(&app)?;
        Ok(client.podcasts(section, &session).await?)
    }
    .await
    .into()
}

/// The next rows of one part of the podcasts page.
#[tauri::command]
pub(crate) async fn podcasts_more(
    app: AppHandle,
    section: PodcastSection,
    token: Token,
) -> LibraryReply {
    let client = app.state::<Client>();
    async {
        let session = session(&app)?;
        Ok(client.podcasts_more(section, &token, &session).await?)
    }
    .await
    .into()
}

/// What the account listened to.
#[tauri::command]
pub(crate) async fn history(app: AppHandle) -> HistoryReply {
    let client = app.state::<Client>();
    async {
        let session = session(&app)?;
        Ok(client.history(&session).await?)
    }
    .await
    .into()
}

/// The most listens taken out in one go.
const MAX_REMOVALS: usize = 500;

/// Takes listens out of the history.
#[tauri::command]
pub(crate) async fn remove_from_history(app: AppHandle, tokens: Vec<Token>) -> ChangeReply {
    if !(1..=MAX_REMOVALS).contains(&tokens.len()) {
        return ChangeReply::Failed {
            reason: Failure::Unexpected,
        };
    }
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client.remove_from_history(&tokens, &session).await?)
    }
    .await;
    outcome.into()
}

/// Says what the account thinks of a track.
#[tauri::command]
pub(crate) async fn rate(app: AppHandle, video_id: VideoId, rating: Rating) -> ChangeReply {
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        client.rate(&video_id, rating, &session).await?;
        player::rated(&app, &video_id, rating);
        Ok(())
    }
    .await;
    outcome.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_region_out_of_a_locale() {
        assert_eq!(region_of("uk-UA").as_deref(), Some("UA"));
        assert_eq!(region_of("en_US.UTF-8").as_deref(), Some("US"));
        assert_eq!(region_of("zh-Hant-TW").as_deref(), Some("TW"));
        assert_eq!(region_of("uk"), None);
    }
}
