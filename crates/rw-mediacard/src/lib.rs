//! The card of the playing track in Windows' media controls, and the keys of the keyboard and
//! of headphones that work it.
//!
//! The web view would put up a card of its own, under its own name; the app switches that off
//! and keeps this one, so that there is one card, named after the app.

#[cfg(windows)]
mod card;
mod pace;

#[cfg(windows)]
pub use card::MediaCard;
pub use pace::{Change, Pace};

/// What a press of a key, or of a button on the card, asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Asked {
    /// To play.
    Play,
    /// To pause, or to stop.
    Pause,
    /// The track after.
    Next,
    /// The track before.
    Previous,
    /// To go to this many milliseconds into the track.
    Seek(u32),
}

/// What the card says of the track.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Track {
    /// Its name.
    pub title: String,
    /// Who made it.
    pub artist: String,
    /// The album, or empty when unknown.
    pub album: String,
    /// Where its cover is.
    pub artwork: Option<String>,
}

/// What the card is to show.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Now {
    /// The track; without one there is no card.
    pub track: Option<Track>,
    /// Whether it plays.
    pub playing: bool,
    /// Milliseconds into it.
    pub position_ms: u32,
    /// Its length; zero shows no progress, as for a live stream or an advertisement.
    pub duration_ms: u32,
}
