//! What the script in the player page reports. The page is not the app's own, so every
//! message is bounded and every value checked before it is used.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::view::Repeat;

/// Longest message read, in bytes. A full queue takes about a third of it.
const MAX_MESSAGE: usize = 512 * 1024;

/// One thing the page saw.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Report {
    /// The page's player is there and listens.
    Ready,
    /// The track changed, or was told again.
    Song {
        /// The track.
        video_id: String,
        /// The list it plays from.
        playlist_id: Option<String>,
        /// Its name as uploaded.
        title: String,
        /// Its channel.
        author: String,
        /// Its length.
        seconds: Option<f64>,
        /// Its cover.
        artwork: Option<String>,
        /// The site's kind of video, such as a podcast episode.
        video_type: Option<String>,
        /// The owner of the channel, for podcast episodes.
        owner: Option<String>,
    },
    /// Sound started or stopped.
    Playback {
        /// Whether it stopped.
        paused: bool,
        /// Seconds into the track.
        time: f64,
    },
    /// The clock moved.
    Time {
        /// Seconds into the track.
        time: f64,
    },
    /// Loudness changed.
    Volume {
        /// From 0 to 100.
        volume: f64,
        /// Whether sound is off.
        muted: bool,
    },
    /// The repeat mode.
    Repeat {
        /// The mode.
        mode: Repeat,
    },
    /// Whether the queue is shuffled.
    Shuffle {
        /// On or off.
        on: bool,
    },
    /// An advertisement began or ended.
    Ad {
        /// Whether one plays.
        on: bool,
    },
    /// The page began or stopped waiting for data.
    Buffering {
        /// Whether it waits.
        on: bool,
    },
    /// The site refused the track.
    Unavailable {
        /// The track.
        video_id: String,
    },
    /// Tracks that were to be added to the queue were, or were not.
    Added {
        /// Whether they were to play after the current one.
        next: bool,
        /// How many the page added; zero when it added none.
        added: u32,
        /// How many there were to add.
        total: u32,
    },
    /// A row was taken out of the queue.
    Removed,
    /// A row of the queue went to another place.
    Moved,
    /// What is queued. A long queue comes as the rows around the current one.
    Queue {
        /// Where the first of these rows stands in the page's queue.
        offset: u32,
        /// The rows.
        rows: Vec<QueueRow>,
    },
}

/// A name under a queue row that leads to a page, as the page has it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RowLink {
    /// The words shown.
    pub name: String,
    /// The page.
    pub browse_id: String,
}

/// A row of the page's queue, as the page has it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct QueueRow {
    /// The track.
    pub video_id: String,
    /// Its name.
    pub title: String,
    /// Who made it.
    pub artist: String,
    /// The names under the track that lead to a page.
    pub links: Vec<RowLink>,
    /// Its cover.
    pub artwork: Option<String>,
    /// How long it is, such as "3:45".
    pub length: Option<String>,
    /// Whether it is the current row.
    pub selected: bool,
}

/// A report and the page load it came from, so that a page being replaced is not heard.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct PageMessage {
    /// Made up anew by every page load.
    pub doc: String,
    /// What it saw.
    pub report: Report,
}

impl PageMessage {
    /// Reads a message, `None` when it is too long or not one.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        if text.len() > MAX_MESSAGE {
            return None;
        }
        let message: Self = serde_json::from_str(text).ok()?;
        (1..=64).contains(&message.doc.len()).then_some(message)
    }
}
