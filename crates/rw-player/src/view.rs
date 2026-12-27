//! What the interface sees of the player, and what it may ask of it.

use rw_domain::catalog::{Credit, Rating};
use rw_domain::{BrowseId, PlaylistId, VideoId};
use serde::{Deserialize, Serialize};
use specta::Type;

/// Something the person never wants to hear.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Blocked {
    /// One track.
    Song {
        /// The track.
        video_id: VideoId,
        /// Its name and artist, for the list in the settings.
        name: String,
    },
    /// Everything by one artist.
    Artist {
        /// The artist's page; some names have none.
        browse_id: Option<BrowseId>,
        /// The artist's name.
        name: String,
    },
}

/// Whether the queue or the track starts over.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Repeat {
    /// Playback ends with the queue.
    #[default]
    Off,
    /// The queue starts over.
    All,
    /// The track starts over.
    One,
}

/// The track the page plays.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    /// The track.
    pub video_id: VideoId,
    /// The list it plays from.
    pub playlist_id: Option<PlaylistId>,
    /// Its name, without the noise uploads add.
    pub title: String,
    /// Who made it.
    pub artist: String,
    /// Its cover.
    pub artwork: Option<String>,
    /// In milliseconds; zero when unknown, as for a live stream.
    pub duration_ms: u32,
}

/// What went wrong.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ProblemKind {
    /// The site will not play this track.
    Unavailable,
    /// The page did not come up in time.
    Timeout,
    /// Nothing but unwanted tracks lies ahead.
    Unwanted,
}

/// Something to tell the person, once per number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct Problem {
    /// Grows with every new problem.
    pub number: u32,
    /// What it is.
    pub kind: ProblemKind,
}

/// How a change of the queue that was asked for went.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum QueueEvent {
    /// Tracks were added.
    Added {
        /// Whether they play after the current one.
        next: bool,
        /// How many were added.
        added: u32,
        /// How many there were to add.
        total: u32,
    },
    /// Nothing was added.
    AddFailed,
    /// A row was taken out.
    Removed,
    /// A row went to another place.
    Moved,
}

/// A [`QueueEvent`] to tell the person, once per number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct QueueChange {
    /// Grows with every new change.
    pub number: u32,
    /// What happened.
    pub event: QueueEvent,
}

/// The state of the player.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "independent facts the interface shows, not states of one machine"
)]
pub struct View {
    /// The current track, once the page has named one.
    pub song: Option<Song>,
    /// A track was asked for and has not come up yet.
    pub starting: Option<VideoId>,
    /// Whether sound is stopped.
    pub paused: bool,
    /// Milliseconds into the track.
    pub elapsed_ms: u32,
    /// From 0 to 100.
    pub volume: u8,
    /// Whether sound is off.
    pub muted: bool,
    /// The repeat mode.
    pub repeat: Repeat,
    /// Whether the queue is shuffled.
    pub shuffle: bool,
    /// An advertisement plays.
    pub ad: bool,
    /// The page waits for data.
    pub buffering: bool,
    /// The latest problem.
    pub problem: Option<Problem>,
    /// The latest change of the queue that was asked for.
    pub queue_change: Option<QueueChange>,
    /// What the account was last made to think of the current track, in any window.
    pub rated: Option<Rating>,
    /// A track that was on its way waits for a call to end.
    pub held: bool,
}

impl Default for View {
    fn default() -> Self {
        Self {
            song: None,
            starting: None,
            paused: true,
            elapsed_ms: 0,
            volume: 100,
            muted: false,
            repeat: Repeat::Off,
            shuffle: false,
            ad: false,
            buffering: false,
            problem: None,
            queue_change: None,
            rated: None,
            held: false,
        }
    }
}

/// A track in the queue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct QueueEntry {
    /// The track.
    pub video_id: VideoId,
    /// Its name.
    pub title: String,
    /// Who made it.
    pub artist: String,
    /// The artists that have a page.
    pub artists: Vec<Credit>,
    /// The album, when the queue names it.
    pub album: Option<Credit>,
    /// Its cover.
    pub artwork: Option<String>,
    /// How long it is, such as "3:45".
    pub length: Option<String>,
    /// Whether it is the current one.
    pub selected: bool,
}

/// What is queued. Sent apart from [`View`], which changes many times a second.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Queue {
    /// Where the first entry stands in the page's queue.
    pub offset: u32,
    /// The tracks.
    pub entries: Vec<QueueEntry>,
}

/// What a person can do to the player.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Command {
    /// Sound on.
    Play,
    /// Sound off.
    Pause,
    /// Whichever of the two the state calls for.
    Toggle,
    /// The next track.
    Next,
    /// The previous track, or the start of this one.
    Previous,
    /// Jump to a place in the track.
    SeekTo {
        /// Milliseconds from the start.
        ms: u32,
    },
    /// Jump back or ahead.
    SeekBy {
        /// Milliseconds; negative goes back.
        ms: i32,
    },
    /// Set how loud.
    SetVolume {
        /// From 0 to 100.
        level: u8,
    },
    /// Sound off or back on, keeping the level.
    ToggleMute,
    /// Shuffle the queue or not.
    ToggleShuffle,
    /// Off, all, one.
    CycleRepeat,
    /// Play this row of the queue.
    #[serde(rename_all = "camelCase")]
    Jump {
        /// Where the row stands in the page's queue.
        index: u32,
        /// The track in it, so that a queue that has moved on is left alone.
        video_id: VideoId,
    },
    /// Take this row out of the queue. The playing row stays.
    #[serde(rename_all = "camelCase")]
    Remove {
        /// Where the row stands in the page's queue.
        index: u32,
        /// The track in it.
        video_id: VideoId,
    },
    /// Move this row to another place of the queue. The playing row stays.
    #[serde(rename_all = "camelCase")]
    Move {
        /// Where the row stands in the page's queue.
        index: u32,
        /// The track in it.
        video_id: VideoId,
        /// Where it is to stand.
        to: u32,
    },
    /// Move this row to right after the playing one.
    #[serde(rename_all = "camelCase")]
    PlayNext {
        /// Where the row stands in the page's queue.
        index: u32,
        /// The track in it.
        video_id: VideoId,
    },
}
