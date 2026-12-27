//! What is kept for the next launch, and how it is brought back.

use rw_domain::{PlaylistId, VideoId};
use serde::{Deserialize, Serialize};

use super::{Effect, Engine, MAX_VOLUME, Target};
use crate::page::call;
use crate::view::{Command, Repeat, Song};

/// How far a track has to move on before its place is saved again.
const SAVE_EVERY_MS: u32 = 5_000;
/// How near the asked place the page has to get for a track to count as brought back.
const ARRIVED_MS: u32 = 3_000;

/// The choices and the last track, which the player page forgets when it is loaded again.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Kept {
    /// The chosen loudness, from 0 to 100.
    pub volume: Option<u8>,
    /// Whether sound is off.
    pub muted: bool,
    /// The repeat mode.
    pub repeat: Repeat,
    /// Whether the queue is shuffled.
    pub shuffle: bool,
    /// What played last.
    pub last: Option<Last>,
}

/// The track to bring back at the next launch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Last {
    /// The track.
    pub video_id: VideoId,
    /// The list it played from.
    pub playlist_id: Option<PlaylistId>,
    /// Milliseconds into it.
    pub elapsed_ms: u32,
}

/// Where bringing back the last launch's track stands.
#[derive(Debug, Clone, Copy, Default)]
pub(super) enum Resume {
    /// Nothing was asked to play since the app started.
    #[default]
    Open,
    /// The track is on its way to where it was left.
    Going {
        at_ms: u32,
        /// Whether the page was told to go there.
        sought: bool,
    },
    /// The track got there, or the person chose something themselves.
    Over,
}

impl Resume {
    pub(super) const fn is_going(self) -> bool {
        matches!(self, Self::Going { .. })
    }
}

/// What a new page has still to be told.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Untold {
    mute: bool,
    repeat: bool,
    shuffle: bool,
}

impl Untold {
    pub(super) const ALL: Self = Self {
        mute: true,
        repeat: true,
        shuffle: true,
    };
}

impl Engine {
    /// Takes what was kept at the last launch.
    pub fn restore(&mut self, kept: Kept) {
        if let Some(volume) = kept.volume {
            self.view.volume = volume.min(MAX_VOLUME);
        }
        self.view.muted = kept.muted;
        self.view.repeat = kept.repeat;
        self.view.shuffle = kept.shuffle;
        self.kept = kept;
    }

    /// What to keep for the next launch, and a number that changes whenever that does.
    #[must_use]
    pub fn kept(&self) -> (&Kept, u32) {
        (&self.kept, self.kept_revision)
    }

    /// Brings back the last track, quiet and where it was left. Nothing happens once something
    /// was asked to play.
    pub fn resume(&mut self, signed_in: bool) -> Vec<Effect> {
        if !matches!(self.resume, Resume::Open) {
            return Vec::new();
        }
        self.resume = Resume::Over;
        let Some(last) = self.kept.last.clone() else {
            return Vec::new();
        };
        self.announced = Some(last.video_id.clone());
        self.view.starting = Some(last.video_id.clone());
        self.target = Some(Target {
            video: last.video_id,
            playlist: last.playlist_id,
            signed_in,
        });
        self.reloads = 0;
        self.wants_play = false;
        self.holds_pause = true;
        if last.elapsed_ms > 0 {
            self.resume = Resume::Going {
                at_ms: last.elapsed_ms,
                sought: false,
            };
        }
        self.navigate()
    }

    /// Saves the place in the track as it is now, for quitting.
    pub fn keep_position(&mut self) {
        self.remember_position(true);
    }

    /// Forgets the last track, which belongs to the account that played it. The choices stay.
    pub(super) fn forget_last(&mut self) {
        if self.kept.last.take().is_some() {
            self.kept_changed();
        }
    }

    fn kept_changed(&mut self) {
        self.kept_revision = self.kept_revision.wrapping_add(1);
    }

    /// A song was named: it is what the next launch brings back.
    pub(super) fn remember_song(&mut self, song: &Song) {
        let elapsed_ms = self
            .kept
            .last
            .as_ref()
            .filter(|last| last.video_id == song.video_id)
            .map_or(0, |last| last.elapsed_ms);
        let last = Last {
            video_id: song.video_id.clone(),
            playlist_id: song.playlist_id.clone(),
            elapsed_ms,
        };
        if self.kept.last.as_ref() != Some(&last) {
            self.kept.last = Some(last);
            self.kept_changed();
        }
    }

    pub(super) fn remember_position(&mut self, force: bool) {
        // A brought back track is at zero until it gets there; that is not its place.
        if self.view.ad || self.resume.is_going() {
            return;
        }
        let elapsed = self.view.elapsed_ms;
        let Some(song) = &self.view.song else {
            return;
        };
        let Some(last) = &mut self.kept.last else {
            return;
        };
        let moved = last.elapsed_ms.abs_diff(elapsed);
        if last.video_id == song.video_id && moved > 0 && (force || moved >= SAVE_EVERY_MS) {
            last.elapsed_ms = elapsed;
            self.kept_changed();
        }
    }

    /// Takes note of what the person chose.
    pub(super) fn remember_choice(&mut self, command: &Command) {
        let before = self.kept.clone();
        match *command {
            Command::SetVolume { level } => {
                self.kept.volume = Some(level.min(MAX_VOLUME));
                self.kept.muted &= level == 0;
            }
            Command::ToggleMute => self.kept.muted = !self.view.muted,
            Command::ToggleShuffle => self.kept.shuffle = !self.view.shuffle,
            Command::CycleRepeat => self.kept.repeat = after(self.view.repeat),
            // Going somewhere else gives up the way back.
            Command::SeekTo { .. }
            | Command::SeekBy { .. }
            | Command::Next
            | Command::Previous
            | Command::Jump { .. } => self.resume = Resume::Over,
            _ => {}
        }
        if self.kept != before {
            self.kept_changed();
        }
    }

    /// The call that takes a brought back track to its place, once the page has named it.
    pub(super) fn seek_back(&mut self, song: &Song) -> Option<Effect> {
        let Resume::Going { at_ms, sought } = self.resume else {
            return None;
        };
        if self
            .target
            .as_ref()
            .is_none_or(|target| target.video != song.video_id)
        {
            self.resume = Resume::Over;
            return None;
        }
        if sought {
            return None;
        }
        self.resume = Resume::Going {
            at_ms,
            sought: true,
        };
        Some(Effect::Run(call("seekTo", Some(f64::from(at_ms) / 1000.0))))
    }

    /// Ends the way back once the page is where it was asked to go.
    pub(super) fn arrive(&mut self) {
        if let Resume::Going {
            at_ms,
            sought: true,
        } = self.resume
            && self.view.elapsed_ms.abs_diff(at_ms) < ARRIVED_MS
        {
            self.resume = Resume::Over;
        }
    }

    pub(super) fn told_volume(&mut self, muted: bool) -> Vec<Effect> {
        if std::mem::take(&mut self.untold.mute) && muted != self.kept.muted {
            vec![Effect::Run(call("toggleMute", None))]
        } else {
            Vec::new()
        }
    }

    pub(super) fn told_repeat(&mut self, mode: Repeat) -> Vec<Effect> {
        if !std::mem::take(&mut self.untold.repeat) {
            return Vec::new();
        }
        // The page can only step through the modes.
        let mut mode = mode;
        let mut effects = Vec::new();
        while mode != self.kept.repeat {
            mode = after(mode);
            effects.push(Effect::Run(call("cycleRepeat", None)));
        }
        effects
    }

    pub(super) fn told_shuffle(&mut self, on: bool) -> Vec<Effect> {
        if std::mem::take(&mut self.untold.shuffle) && on != self.kept.shuffle {
            vec![Effect::Run(call("toggleShuffle", None))]
        } else {
            Vec::new()
        }
    }
}

/// The mode that the page's repeat button goes to from `mode`.
const fn after(mode: Repeat) -> Repeat {
    match mode {
        Repeat::Off => Repeat::All,
        Repeat::All => Repeat::One,
        Repeat::One => Repeat::Off,
    }
}
