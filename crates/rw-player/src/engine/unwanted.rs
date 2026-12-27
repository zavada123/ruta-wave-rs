//! Tracks the person does not want to hear: the blocked ones, and those they dislike. What
//! plays is moved past, and the next row of the queue is taken out before it is reached.

use std::collections::HashSet;

use rw_domain::VideoId;
use rw_domain::catalog::{Credit, Rating};

use super::{Effect, Engine};
use crate::page::{call, on_row};
use crate::view::{Blocked, Command, ProblemKind, Repeat};

/// The most tracks moved past in a row: a queue of nothing but these would go round.
const PASSES: usize = 30;

#[derive(Debug, Default)]
pub(super) struct Unwanted {
    blocked: Vec<Blocked>,
    skip_disliked: bool,
    /// Tracks the account was found to dislike since the app started.
    disliked: HashSet<VideoId>,
    /// The track the person picked; a dislike does not keep that one from playing.
    pub(super) chosen: Option<VideoId>,
    /// The track the page was told to move past, so that it is told once.
    passing: Option<VideoId>,
    /// Tracks moved past in a row.
    passed: usize,
    /// The person last went back, so moving past goes back too.
    pub(super) backwards: bool,
    /// The row ahead that was last taken out of the queue.
    removed: Option<VideoId>,
    /// Removals of the app's own that the page has yet to confirm; they are not told of.
    pub(super) silent: u8,
}

impl Unwanted {
    /// The choices alone, for another account.
    pub(super) fn carried(&mut self) -> Self {
        Self {
            blocked: std::mem::take(&mut self.blocked),
            skip_disliked: self.skip_disliked,
            ..Self::default()
        }
    }

    /// The person did something: what was moved past counts no more.
    pub(super) fn begin_again(&mut self) {
        self.passing = None;
        self.passed = 0;
        self.removed = None;
    }

    /// Takes note of where the person asked the player to go.
    pub(super) fn follow(&mut self, command: &Command) {
        self.begin_again();
        match command {
            Command::Jump { video_id, .. } => {
                self.chosen = Some(video_id.clone());
                self.backwards = false;
            }
            Command::Next | Command::Previous => {
                self.chosen = None;
                self.backwards = matches!(command, Command::Previous);
            }
            _ => {}
        }
    }

    fn refuses(&self, video: &VideoId, artist: &str, credits: &[Credit]) -> bool {
        if self.skip_disliked
            && self.disliked.contains(video)
            && self.chosen.as_ref() != Some(video)
        {
            return true;
        }
        self.blocked.iter().any(|blocked| match blocked {
            Blocked::Song { video_id, .. } => video_id == video,
            Blocked::Artist { browse_id, name } => {
                credits.iter().any(|credit| {
                    browse_id.as_ref() == Some(&credit.page.browse_id) || same(&credit.name, name)
                }) || names(artist).any(|each| same(each, name))
            }
        })
    }
}

/// The names in a byline such as "A, B & C".
fn names(byline: &str) -> impl Iterator<Item = &str> {
    std::iter::once(byline).chain(
        byline
            .split([',', '&'])
            .flat_map(|part| part.split(" та "))
            .map(str::trim),
    )
}

fn same(one: &str, other: &str) -> bool {
    one.to_lowercase() == other.to_lowercase()
}

impl Engine {
    /// What is never to be heard, and whether disliked tracks are moved past too.
    pub fn block(&mut self, blocked: Vec<Blocked>, skip_disliked: bool) -> Vec<Effect> {
        self.unwanted.blocked = blocked;
        self.unwanted.skip_disliked = skip_disliked;
        self.unwanted.begin_again();
        self.weed()
    }

    /// The site says what the account thinks of a track, as it came up.
    pub fn known_rating(&mut self, video: &VideoId, rating: Rating) -> Vec<Effect> {
        if rating == Rating::Dislike {
            self.unwanted.disliked.insert(video.clone());
        } else {
            self.unwanted.disliked.remove(video);
        }
        self.weed()
    }

    /// Moves past the current track if it is unwanted, and takes the next one out if that is.
    pub(super) fn weed(&mut self) -> Vec<Effect> {
        let mut effects = self.pass_current();
        effects.extend(self.drop_next());
        effects
    }

    /// Whether the current track is one to move past.
    pub(super) fn unwanted_now(&self) -> Option<VideoId> {
        let song = self.view.song.as_ref()?;
        let credits = self
            .queue
            .entries
            .iter()
            .find(|entry| entry.video_id == song.video_id)
            .map_or(&[][..], |entry| entry.artists.as_slice());
        self.unwanted
            .refuses(&song.video_id, &song.artist, credits)
            .then(|| song.video_id.clone())
    }

    /// Moves past what plays, or is about to, when it is unwanted. A paused track waits until
    /// it is to be heard.
    pub(super) fn pass_current(&mut self) -> Vec<Effect> {
        if self.document.is_none()
            || self.view.ad
            || self.view.starting.is_some()
            || (self.view.paused && !self.wants_play)
        {
            return Vec::new();
        }
        let Some(video) = self.unwanted_now() else {
            return Vec::new();
        };
        if self.unwanted.passing.as_ref() == Some(&video) {
            return Vec::new();
        }
        let entries = &self.queue.entries;
        let at = entries.iter().position(|entry| entry.video_id == video);
        let further = at.is_none_or(|at| {
            at + 1 < entries.len() || self.view.repeat == Repeat::All || self.unwanted.backwards
        });
        if !further || self.unwanted.passed >= PASSES {
            self.wants_play = false;
            self.fail(ProblemKind::Unwanted);
            return vec![Effect::Run(call("pause", None))];
        }
        self.unwanted.passing = Some(video);
        self.unwanted.passed += 1;
        self.wants_play = true;
        let way = if self.unwanted.backwards {
            "previous"
        } else {
            "next"
        };
        vec![Effect::Run(call(way, None))]
    }

    /// A track that may be heard is up.
    pub(super) fn wanted_is_up(&mut self) {
        if self.unwanted_now().is_none() {
            self.unwanted.passed = 0;
            self.unwanted.passing = None;
        }
    }

    /// Takes the row after the current one out of the queue when it is unwanted, so that not
    /// even its start is heard. One row at a time: the page answers with the new queue.
    pub(super) fn drop_next(&mut self) -> Option<Effect> {
        if self.document.is_none() || self.view.ad {
            return None;
        }
        let current = &self.view.song.as_ref()?.video_id;
        let at = self
            .queue
            .entries
            .iter()
            .position(|entry| entry.video_id == *current)?
            + 1;
        let next = self.queue.entries.get(at)?;
        if !self
            .unwanted
            .refuses(&next.video_id, &next.artist, &next.artists)
            || self.unwanted.removed.as_ref() == Some(&next.video_id)
        {
            return None;
        }
        let index = self.queue.offset.checked_add(u32::try_from(at).ok()?)?;
        let video = next.video_id.clone();
        let effect = Effect::Run(on_row("remove", index, &video));
        self.unwanted.removed = Some(video);
        self.unwanted.silent = self.unwanted.silent.saturating_add(1);
        Some(effect)
    }
}
