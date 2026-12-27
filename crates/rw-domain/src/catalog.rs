//! What the pages of the catalogue hold.

use std::str::FromStr;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::playlist::Privacy;
use crate::{BrowseId, ChannelId, PlaylistId, VideoId};

/// Longest token accepted; continuation tokens run to a few kilobytes.
const MAX_TOKEN_LEN: usize = 16 * 1024;

/// The text is not a usable token.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("not a YouTube Music token")]
pub struct InvalidToken;

/// An opaque value `YouTube Music` hands out and takes back: page parameters or a continuation.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(try_from = "String", into = "String")]
#[specta(type = String)]
pub struct Token(Box<str>);

impl Token {
    /// The token as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl FromStr for Token {
    type Err = InvalidToken;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        let fits = (1..=MAX_TOKEN_LEN).contains(&text.len());
        let plain = text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"_-%=+/.".contains(&byte));
        if fits && plain {
            Ok(Self(text.into()))
        } else {
            Err(InvalidToken)
        }
    }
}

impl TryFrom<String> for Token {
    type Error = InvalidToken;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        value.parse()
    }
}

impl From<Token> for String {
    fn from(token: Token) -> Self {
        token.0.into()
    }
}

/// Longest search query, in characters.
const MAX_QUERY_LEN: usize = 200;

/// What a person typed to search for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(try_from = "String", into = "String")]
#[specta(type = String)]
pub struct Query(Box<str>);

/// The text cannot be searched for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("expected 1 to {MAX_QUERY_LEN} characters without control characters")]
pub struct InvalidQuery;

impl Query {
    /// The query as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<Query> for String {
    fn from(query: Query) -> Self {
        query.0.into()
    }
}

impl TryFrom<String> for Query {
    type Error = InvalidQuery;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        let fits = (1..=MAX_QUERY_LEN).contains(&value.chars().count());
        if fits && !value.trim().is_empty() && !value.chars().any(char::is_control) {
            Ok(Self(value.into_boxed_str()))
        } else {
            Err(InvalidQuery)
        }
    }
}

/// A country the charts can be shown for, as two capital letters. `ZZ` is the whole world.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(try_from = "String", into = "String")]
#[specta(type = String)]
pub struct CountryCode(Box<str>);

/// The text is not a country code.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("expected two capital letters")]
pub struct InvalidCountryCode;

impl CountryCode {
    /// The code as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for CountryCode {
    type Error = InvalidCountryCode;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        if value.len() == 2 && value.bytes().all(|byte| byte.is_ascii_uppercase()) {
            Ok(Self(value.into_boxed_str()))
        } else {
            Err(InvalidCountryCode)
        }
    }
}

impl From<CountryCode> for String {
    fn from(code: CountryCode) -> Self {
        code.0.into()
    }
}

/// A page of the catalogue, and the variant of it to show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BrowseTarget {
    /// Which page.
    pub browse_id: BrowseId,
    /// Which variant: a filter, a mood, a sort order.
    pub params: Option<Token>,
}

/// The kinds of page that are not made of shelves alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntityKind {
    /// An album.
    Album,
    /// An artist.
    Artist,
    /// A playlist or a mix.
    Playlist,
    /// A podcast show.
    Podcast,
}

impl EntityKind {
    /// The kind of page a target opens, or `None` for a page of shelves, such as Explore or a
    /// list behind "Show all". The interface has the same rule.
    #[must_use]
    pub fn of(target: &BrowseTarget) -> Option<Self> {
        let id = target.browse_id.as_str();
        if id.starts_with("VL") {
            Some(Self::Playlist)
        } else if id.starts_with("MPSP") {
            Some(Self::Podcast)
        } else if id.starts_with("MPREb") {
            Some(Self::Album)
        } else if id.starts_with("UC") && target.params.is_none() {
            // With parameters, a channel is a list of an artist's releases.
            Some(Self::Artist)
        } else {
            None
        }
    }
}

/// What choosing an item leads to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Target {
    /// A song or a music video.
    Song {
        /// The track.
        video_id: VideoId,
        /// The list it is played from.
        playlist_id: Option<PlaylistId>,
        /// Whether it is a music video.
        video: bool,
    },
    /// A podcast episode.
    Episode {
        /// The track.
        video_id: VideoId,
    },
    /// An album.
    Album {
        /// Its page.
        page: BrowseTarget,
        /// What its play button plays.
        playlist_id: Option<PlaylistId>,
    },
    /// An artist.
    Artist {
        /// Their page.
        page: BrowseTarget,
    },
    /// A playlist or a mix.
    Playlist {
        /// Its page.
        page: BrowseTarget,
        /// What its play button plays.
        playlist_id: Option<PlaylistId>,
    },
    /// A podcast show.
    Podcast {
        /// Its page.
        page: BrowseTarget,
    },
    /// A button that opens another page, such as a mood.
    Link {
        /// The page.
        page: BrowseTarget,
    },
}

/// Which way a chart entry moved.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Trend {
    /// Higher than before.
    Up,
    /// Lower than before.
    Down,
    /// Where it was.
    Same,
}

/// A place in a chart.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct Rank {
    /// Counted from one.
    pub position: u32,
    /// How it moved, when the chart says.
    pub trend: Option<Trend>,
}

/// An artist or an album named under a title.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Credit {
    /// Its name.
    pub name: String,
    /// Its page.
    pub page: BrowseTarget,
}

/// One card or row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    /// What choosing it leads to.
    pub target: Target,
    /// Its name.
    pub title: String,
    /// The line under the name.
    pub subtitle: Option<String>,
    /// The artists named in that line.
    pub artists: Vec<Credit>,
    /// The album named in that line.
    pub album: Option<Credit>,
    /// Cover art, always from a Google image host.
    pub thumbnail: Option<String>,
    /// Marked as explicit.
    pub explicit: bool,
    /// Length, as the site shows it.
    pub duration: Option<String>,
    /// Place in a chart.
    pub rank: Option<Rank>,
    /// Colour of a mood button, as `0xAARRGGBB`.
    pub stripe: Option<u32>,
    /// `false` when the site greys the track out: it cannot be played.
    pub available: bool,
    /// What an episode is about.
    pub description: Option<String>,
    /// How much of an episode has been heard, in percent.
    pub played: Option<u8>,
    /// Its place in the playlist listed, where the site names one.
    pub set_video_id: Option<Token>,
    /// What the account thinks of the track, where the row says.
    pub rating: Option<Rating>,
}

/// How a shelf lays out its items.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Layout {
    /// A row of cards that scrolls sideways.
    Cards,
    /// Columns of rows that scroll sideways.
    Rows,
    /// Cards that wrap.
    Grid,
    /// A vertical list.
    List,
}

/// A titled group of items.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Shelf {
    /// Heading.
    pub title: Option<String>,
    /// Small text above the heading.
    pub strapline: Option<String>,
    /// The page behind "Show all".
    pub more: Option<BrowseTarget>,
    /// How to lay the items out.
    pub layout: Layout,
    /// The items, never empty.
    pub items: Vec<Item>,
}

/// A filter button above a page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Chip {
    /// Its label.
    pub title: String,
    /// The filtered page.
    pub page: BrowseTarget,
    /// Whether it is the current filter.
    pub selected: bool,
}

/// A country in the charts' list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Country {
    /// Sent back to show its charts.
    pub code: CountryCode,
    /// Its name, in the language of the request.
    pub name: String,
}

/// What a play, shuffle or radio button plays. At least one of the two identifiers is there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Watch {
    /// The first track, when the button names one.
    pub video_id: Option<VideoId>,
    /// The list it plays.
    pub playlist_id: Option<PlaylistId>,
    /// How the list is to be queued, such as shuffled.
    pub params: Option<Token>,
}

/// Who a page is by. Some, such as the site's own lists, have no page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Owner {
    /// Their name.
    pub name: String,
    /// Their page.
    pub page: Option<BrowseTarget>,
}

/// The top of an album, a playlist or a podcast show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    /// Its name.
    pub title: String,
    /// What it is and from when, such as "Album • 1997".
    pub subtitle: Option<String>,
    /// How many tracks and how long.
    pub details: Option<String>,
    /// What it is about.
    pub description: Option<String>,
    /// Cover art, always from a Google image host.
    pub thumbnail: Option<String>,
    /// Who made it.
    pub owners: Vec<Owner>,
    /// Marked as explicit.
    pub explicit: bool,
    /// What the play button plays.
    pub play: Option<Watch>,
    /// The same, shuffled.
    pub shuffle: Option<Watch>,
    /// A mix that starts from it.
    pub radio: Option<Watch>,
    /// For a page that can be kept in the library; `None` for one's own playlist.
    pub bookmark: Option<Bookmark>,
}

/// Keeping a page in the library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    /// The list the site keeps it as.
    pub playlist_id: PlaylistId,
    /// Whether it is kept now.
    pub saved: bool,
}

/// Whether the account follows a channel. A guest follows none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    /// What to subscribe to.
    pub channel_id: ChannelId,
    /// Already followed.
    pub subscribed: bool,
}

/// An artist's page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ArtistPage {
    /// Their name.
    pub name: String,
    /// The large picture at the top.
    pub thumbnail: Option<String>,
    /// How many follow them, as the site words it.
    pub subscribers: Option<String>,
    /// `None` when the page has no button to follow them.
    pub subscription: Option<Subscription>,
    /// Plays their songs shuffled.
    pub shuffle: Option<Watch>,
    /// A mix that starts from them.
    pub radio: Option<Watch>,
    /// Songs, albums and the rest.
    pub shelves: Vec<Shelf>,
    /// Who they are.
    pub description: Option<String>,
    /// How often they were watched.
    pub views: Option<String>,
}

/// The page of an album, an artist, a playlist or a podcast show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Entity {
    /// An album with its tracks.
    Album {
        /// The top of the page.
        header: Box<Header>,
        /// The tracks, numbered through [`Item::rank`].
        tracks: Vec<Item>,
        /// Other versions and more to discover.
        shelves: Vec<Shelf>,
    },
    /// An artist.
    Artist {
        /// Everything on it.
        artist: Box<ArtistPage>,
    },
    /// A playlist.
    Playlist {
        /// The top of the page.
        header: Box<Header>,
        /// The first part of the tracks.
        tracks: Vec<Item>,
        /// Asks for the next part of the tracks.
        continuation: Option<Token>,
        /// Asks for what the site shows below the tracks.
        related: Option<Token>,
        /// The account made it, so its tracks can be taken out.
        owned: bool,
        /// Who can see it, told to its owner only.
        privacy: Option<Privacy>,
    },
    /// A podcast show.
    Podcast {
        /// The top of the page.
        header: Box<Header>,
        /// The first part of the episodes.
        episodes: Vec<Item>,
        /// Asks for the next part.
        continuation: Option<Token>,
    },
}

/// The next part of a list of tracks or episodes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ListPart {
    /// The rows.
    pub items: Vec<Item>,
    /// Asks for the part after this one.
    pub continuation: Option<Token>,
}

/// Another selection for the radio that follows a track.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct QueueChip {
    /// Its label.
    pub title: String,
    /// Whether it is the current one.
    pub selected: bool,
    /// The radio to play the track from.
    pub playlist_id: PlaylistId,
}

/// What the person thinks of a track.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Rating {
    /// It is among the liked songs.
    Like,
    /// The site plays less like it.
    Dislike,
    /// Neither.
    Indifferent,
}

/// What the site tells beside the track that plays.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TrackDetails {
    /// The name of the list the queue came from.
    pub playing_from: Option<String>,
    /// That list's page, when it is a playlist or an album.
    pub source: Option<BrowseTarget>,
    /// Other selections for the radio.
    pub chips: Vec<QueueChip>,
    /// Where the words of the song are.
    pub lyrics: Option<BrowseTarget>,
    /// Where related music is.
    pub related: Option<BrowseTarget>,
    /// What the account thinks of the track; `None` when the answer does not say.
    pub rating: Option<Rating>,
}

/// The words of a song as one text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlainLyrics {
    /// Lines separated by line feeds; blank lines part the verses.
    pub text: String,
    /// Who they are from.
    pub source: Option<String>,
}

/// One line of a song and when it is sung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TimedLine {
    /// The words.
    pub text: String,
    /// Milliseconds into the track.
    pub start_ms: u32,
    /// Where it ends, when that is known.
    pub end_ms: Option<u32>,
}

/// The words of a song line by line, in the order sung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TimedLyrics {
    /// The lines, sorted by their start.
    pub lines: Vec<TimedLine>,
    /// Who they are from.
    pub source: Option<String>,
}

/// What there is of a song's words. Neither means there are none.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    /// The words as one text.
    pub plain: Option<PlainLyrics>,
    /// The words with their times.
    pub timed: Option<TimedLyrics>,
}

/// A text about an artist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct About {
    /// Its heading.
    pub title: Option<String>,
    /// The text.
    pub text: String,
}

/// What the site shows as related to a track.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Related {
    /// Tracks, albums, artists and playlists.
    pub shelves: Vec<Shelf>,
    /// About the artist.
    pub about: Option<About>,
}

/// A catalogue page, or the next part of one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    /// Heading of the page.
    pub title: Option<String>,
    /// Filters.
    pub chips: Vec<Chip>,
    /// Content.
    pub shelves: Vec<Shelf>,
    /// Asks for the next part.
    pub continuation: Option<Token>,
    /// The countries the charts can be shown for; empty on other pages.
    pub countries: Vec<Country>,
    /// The country shown.
    pub country: Option<CountryCode>,
}

/// A filter above search results.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchFilter {
    /// Its label.
    pub title: String,
    /// What to search with.
    pub params: Token,
    /// Whether it is the current filter.
    pub selected: bool,
}

/// The site searched for something other than what was typed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Correction {
    /// What was searched for.
    pub corrected: String,
    /// What was typed.
    pub original: String,
    /// Searches for exactly what was typed.
    pub original_params: Option<Token>,
}

/// The kind of thing a group of unfiltered search results holds, in the order shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SearchKind {
    /// Songs.
    Songs,
    /// Music videos.
    Videos,
    /// Albums.
    Albums,
    /// Artists.
    Artists,
    /// Playlists.
    Playlists,
    /// Podcast shows.
    Podcasts,
    /// Podcast episodes.
    Episodes,
}

/// The first few matches of one kind.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchSection {
    /// What it holds.
    pub kind: SearchKind,
    /// The matches, never empty.
    pub items: Vec<Item>,
    /// The filter that shows all of this kind.
    pub more: Option<Token>,
}

/// The matches of a search.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Results {
    /// Without a filter: a few of each kind.
    Grouped {
        /// The groups.
        sections: Vec<SearchSection>,
    },
    /// With a filter: one long list.
    Filtered {
        /// The matches.
        items: Vec<Item>,
        /// Asks for the next part.
        continuation: Option<Token>,
    },
}

/// Search results, or the next part of a filtered list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    /// Filters.
    pub filters: Vec<SearchFilter>,
    /// Set when the query was corrected.
    pub correction: Option<Correction>,
    /// The best match.
    pub top: Option<Item>,
    /// Following the best match, when it is an artist.
    pub top_subscription: Option<Subscription>,
    /// The other matches.
    pub results: Results,
}

/// A search made before, which the account remembers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PastSearch {
    /// What was searched for.
    pub query: String,
    /// What has it forgotten.
    pub token: Token,
}

/// What the search field offers while one types.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Suggestions {
    /// Searches made before, newest first.
    pub history: Vec<PastSearch>,
    /// What may be being typed.
    pub queries: Vec<String>,
    /// Ready results.
    pub items: Vec<Item>,
}

/// A part of the signed-in person's library.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LibrarySection {
    /// Their playlists and the ones they saved.
    Playlists,
    /// The songs they liked.
    Songs,
    /// The albums they saved.
    Albums,
    /// The artists whose songs they keep.
    Artists,
    /// The artists they subscribe to.
    Subscriptions,
}

/// A part of what the signed-in person keeps of podcasts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum PodcastSection {
    /// The shows they saved.
    Shows,
    /// The episodes they set aside to hear later.
    Episodes,
    /// The channels they subscribe to for their podcasts.
    Channels,
}

/// An order the site can list a part of the library in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySort {
    /// What the site calls it.
    pub title: String,
    /// What asks for it.
    pub token: Token,
    /// Whether this is the order shown.
    pub selected: bool,
}

/// A part of the library, or the next rows of it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPage {
    /// The orders the site offers; empty when it offers none.
    pub sorts: Vec<LibrarySort>,
    /// What is in it.
    pub items: Vec<Item>,
    /// Where to go on.
    pub continuation: Option<Token>,
}

/// A song that was listened to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    /// The song.
    pub item: Item,
    /// What takes this listen out of the history, where the site allows that.
    pub removal: Option<Token>,
}

/// What was listened to on one day, or in one stretch of days.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDay {
    /// What the site calls it, such as "Today".
    pub title: String,
    /// Newest first.
    pub entries: Vec<HistoryEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_takes_base64_and_nothing_that_could_break_a_request() {
        for good in ["ggMCCAQ%3D", "4qmFsgJ-CgxGRW11c2lj_X==", "a.b+c/d"] {
            assert_eq!(good.parse::<Token>().map(String::from), Ok(good.to_owned()));
        }
        for bad in ["", "a b", "a\n", "a\"b", "a&b", "<x>"] {
            assert_eq!(bad.parse::<Token>(), Err(InvalidToken), "{bad:?}");
        }
        "a".repeat(MAX_TOKEN_LEN).parse::<Token>().unwrap();
        assert_eq!(
            "a".repeat(MAX_TOKEN_LEN + 1).parse::<Token>(),
            Err(InvalidToken)
        );
    }
}
