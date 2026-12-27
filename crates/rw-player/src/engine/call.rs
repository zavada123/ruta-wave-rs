//! Keeping quiet while another app is on a call.

use rw_domain::VideoId;

use super::{Effect, Engine};
use crate::page::call;

/// What the end of a call is to bring back.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Held {
    /// This track was playing.
    Playing(VideoId),
    /// A track was on its way.
    Start,
}

/// Where the player stands with a call.
#[derive(Debug, Default)]
pub(super) struct Call {
    /// A call is on and the person has done nothing with the player since it began.
    quiet: bool,
    held: Option<Held>,
}

impl Call {
    pub(super) const fn is_quiet(&self) -> bool {
        self.quiet
    }
}

impl Engine {
    /// A call began: what sounds, or is about to, is held back.
    pub fn call_started(&mut self) -> Vec<Effect> {
        self.call.quiet = true;
        if self.view.starting.is_some() || self.wants_play {
            self.call.held = Some(Held::Start);
            self.view.held = true;
            self.wants_play = false;
            self.holds_pause = true;
        } else if !self.view.paused
            && let Some(song) = &self.view.song
        {
            self.call.held = Some(Held::Playing(song.video_id.clone()));
        }
        if self.document.is_some() && (self.view.held || !self.view.paused) {
            vec![Effect::Run(call("pause", None))]
        } else {
            Vec::new()
        }
    }

    /// The call is over. With `resume`, what it held back plays.
    pub fn call_ended(&mut self, resume: bool) -> Vec<Effect> {
        self.view.held = false;
        self.call.quiet = false;
        let held = self.call.held.take();
        if !resume {
            return Vec::new();
        }
        let play = match held {
            Some(Held::Playing(video)) => {
                self.view.paused
                    && self
                        .view
                        .song
                        .as_ref()
                        .is_some_and(|song| song.video_id == video)
            }
            Some(Held::Start) => {
                self.wants_play = true;
                self.holds_pause = false;
                // One that has not come up yet is told to play when it does.
                self.settled && self.view.paused
            }
            None => false,
        };
        if play && self.document.is_some() {
            vec![Effect::Run(call("play", None))]
        } else {
            Vec::new()
        }
    }

    /// Gives up bringing back what a call held, as when the settings for calls change. With
    /// `still_pausing`, a call that is on stays quiet.
    pub fn forget_call(&mut self, still_pausing: bool) {
        self.call.quiet &= still_pausing;
        self.drop_held();
    }

    /// The person did something with the player: from here on they decide.
    pub(super) fn end_call(&mut self) {
        self.call.quiet = false;
        self.drop_held();
    }

    pub(super) fn drop_held(&mut self) {
        self.call.held = None;
        self.view.held = false;
    }
}
