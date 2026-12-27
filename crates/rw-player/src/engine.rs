//! The state of the player and what each event asks the app to do.

mod call;
mod memory;
mod unwanted;

use std::time::Duration;

use call::Call;
pub use memory::{Kept, Last};
use memory::{Resume, Untold};
use rw_domain::artwork::image_url;
use rw_domain::catalog::{BrowseTarget, Credit, Rating};
use rw_domain::{PageId, PlaylistId, VideoId};
use unwanted::Unwanted;
use url::Url;

use crate::page::{add, call, mix_of, move_row, on_row, watch_url};
use crate::report::{PageMessage, QueueRow, Report, RowLink};
use crate::title::clean;
use crate::view::{
    Command, Problem, ProblemKind, Queue, QueueChange, QueueEntry, QueueEvent, Repeat, Song, View,
};

/// How long a page load may take before it is tried again.
const PAGE_TIMEOUT: Duration = Duration::from_secs(15);
/// How often a load is tried again before giving up.
const RELOADS: u8 = 2;
/// How often a page that should be speaking is listened for, and how many silent turns in a
/// row mean that it froze or crashed. A page that plays tells its time several times a second.
/// Several short turns, so that one long one, as over the sleep of the computer, is not enough.
const LISTEN_EVERY: Duration = Duration::from_secs(5);
const SILENT_TURNS: u8 = 3;
/// The silent turns a page waiting for its sound is allowed: a slow network tells no time
/// either, but a minute of nothing is a page that will not come back by itself.
const WAITING_TURNS: u8 = 12;
/// How long a track that cannot be played stays named before the next one.
const SKIP_AFTER: Duration = Duration::from_secs(3);
/// Longer than any track; a larger time is not believed.
const MAX_SECONDS: f64 = 1e6;
const MAX_VOLUME: u8 = 100;
/// The most rows of the queue that are kept, and the most bytes of a name in one.
const MAX_ROWS: usize = 500;
const MAX_NAME: usize = 1024;
/// The most linked names kept for a row.
const MAX_LINKS: usize = 16;
/// The most tracks one request adds to the queue.
const MAX_ADDED: usize = 200;
const PODCAST_EPISODE: &str = "MUSIC_VIDEO_TYPE_PODCAST_EPISODE";

/// Something the app must do for the engine.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    /// Load this address in the player window.
    Navigate(Url),
    /// Run this script in the player page.
    Run(String),
    /// Call [`Engine::timed_out`] with this number after the given time.
    Watch {
        /// Tells this load apart from later ones.
        load: u64,
        /// How long to wait.
        after: Duration,
    },
    /// Call [`Engine::listened`] after the given time.
    Listen {
        /// How long to wait.
        after: Duration,
    },
    /// Call [`Engine::skip_due`] with this number after the given time.
    Skip {
        /// Tells this wish to move on from later ones.
        ticket: u64,
        /// How long to wait.
        after: Duration,
    },
}

#[derive(Debug, Clone)]
struct Target {
    video: VideoId,
    playlist: Option<PlaylistId>,
    signed_in: bool,
}

/// The rules of playback.
#[derive(Debug, Default)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each says something of its own about the page or about what was asked"
)]
pub struct Engine {
    view: View,
    /// The page load being listened to.
    document: Option<String>,
    /// The page load being replaced; what it still says is ignored.
    replaced: Option<String>,
    target: Option<Target>,
    /// Numbers the page loads asked for.
    load: u64,
    /// Whether the current load has named its track or failed.
    settled: bool,
    reloads: u8,
    /// Reports taken from the page, counted.
    heard: u32,
    /// The count when the page was last listened for, while it is.
    listening: Option<u32>,
    silent_turns: u8,
    /// Whether a play or a pause was asked of the page and nothing has come back since: `true`
    /// for a play.
    asked: Option<bool>,
    /// Numbers the moves past a track that cannot be played; the latest one may be awaited.
    skip: u64,
    skipping: bool,
    /// Tracks in a row that could not be played.
    refused: usize,
    /// Sound was on when the network went.
    dropped: bool,
    /// A fresh page does not start by itself; it is told to once it names the track.
    wants_play: bool,
    /// Pause was pressed while the track was still starting.
    holds_pause: bool,
    /// The choices made in the app and the last track, kept for new pages and launches.
    kept: Kept,
    /// Grows with every change of what is kept.
    kept_revision: u32,
    /// Where bringing back the last launch's track stands.
    resume: Resume,
    /// The last track the person was told about, or did not need to be.
    announced: Option<VideoId>,
    call: Call,
    /// Whether an episode is by whoever the site names its author, not by its channel.
    host_as_artist: bool,
    /// The brand channel the page is to act as; `None` for the personal profile.
    channel: Option<PageId>,
    untold: Untold,
    problems: u32,
    changes: u32,
    queue: Queue,
    /// Grows with every change of the queue.
    queue_revision: u32,
    /// What is never to be heard.
    unwanted: Unwanted,
}

impl Engine {
    /// What the interface shows.
    #[must_use]
    pub fn view(&self) -> &View {
        &self.view
    }

    /// What is queued, and a number that changes whenever that does.
    #[must_use]
    pub fn queue(&self) -> (&Queue, u32) {
        (&self.queue, self.queue_revision)
    }

    /// Forgets the track and the page, keeping the choices. For a change of account.
    pub fn reset(&mut self) {
        self.forget_last();
        let kept = std::mem::take(&mut self.kept);
        let unwanted = self.unwanted.carried();
        *self = Self {
            unwanted,
            announced: self.announced.take(),
            host_as_artist: self.host_as_artist,
            load: self.load,
            kept_revision: self.kept_revision,
            queue_revision: self.queue_revision.wrapping_add(1),
            resume: Resume::Over,
            ..Self::default()
        };
        self.restore(kept);
    }

    /// Whether episodes reported from now on are by their host rather than their channel.
    pub fn show_host(&mut self, wanted: bool) {
        self.host_as_artist = wanted;
    }

    /// Which channel of the account pages loaded from now on act as; `None` for the personal
    /// profile.
    pub fn act_as(&mut self, channel: Option<PageId>) {
        self.channel = channel;
    }

    /// The track to tell the person about, if any: each once, when it can first be heard.
    /// One that is brought back from the last launch is not news.
    pub fn announce(&mut self) -> Option<Song> {
        if self.view.ad || self.view.paused || self.view.starting.is_some() {
            return None;
        }
        let song = self.view.song.as_ref()?;
        if self.announced.as_ref() == Some(&song.video_id) {
            return None;
        }
        self.announced = Some(song.video_id.clone());
        Some(song.clone())
    }

    /// Whether `video` can still be announced, some time after [`Engine::announce`] gave it
    /// out. If an ad came first, it is given out again once the ad is over.
    pub fn still_news(&mut self, video: &VideoId) -> bool {
        if self.view.ad {
            if self.announced.as_ref() == Some(video) {
                self.announced = None;
            }
            return false;
        }
        self.view
            .song
            .as_ref()
            .is_some_and(|song| song.video_id == *video)
    }

    /// Starts a track. `mix` asks for the radio of a track that belongs to no list.
    pub fn play(
        &mut self,
        video: VideoId,
        playlist: Option<PlaylistId>,
        mix: bool,
        signed_in: bool,
    ) -> Vec<Effect> {
        let playlist = playlist.or_else(|| if mix { mix_of(&video) } else { None });
        self.unwanted.begin_again();
        self.unwanted.chosen = Some(video.clone());
        self.unwanted.backwards = false;
        self.view.starting = Some(video.clone());
        self.target = Some(Target {
            video,
            playlist,
            signed_in,
        });
        self.reloads = 0;
        self.wants_play = true;
        self.holds_pause = false;
        self.skipping = false;
        self.refused = 0;
        self.resume = Resume::Over;
        self.end_call();
        self.navigate()
    }

    /// The page load `load` had its time.
    pub fn timed_out(&mut self, load: u64) -> Vec<Effect> {
        if load != self.load || self.settled {
            return Vec::new();
        }
        if self.reloads < RELOADS {
            self.reloads += 1;
            return self.navigate();
        }
        self.settled = true;
        self.view.starting = None;
        self.fail(ProblemKind::Timeout);
        Vec::new()
    }

    /// The network is there again, or gone. What was playing when it went is loaded again
    /// where it is, as the page may not find its way back by itself.
    pub fn network(&mut self, online: bool) -> Vec<Effect> {
        if !online {
            self.dropped = self.view.song.is_some() && !self.view.paused;
            return Vec::new();
        }
        if !std::mem::take(&mut self.dropped) || self.view.paused || self.view.ad {
            return Vec::new();
        }
        self.reloads = 0;
        self.load_again(true)
    }

    /// Whether to wake for [`Engine::listened`]: asked after every change, it says so once at
    /// a time, and only while a living page would have something to say.
    pub fn listen(&mut self) -> Option<Effect> {
        (self.listening.is_none() && self.expects_word()).then(|| {
            self.listening = Some(self.heard);
            Effect::Listen {
                after: LISTEN_EVERY,
            }
        })
    }

    /// The time to listen is over. A page that should be heard and has been silent for several
    /// turns froze or crashed, and is loaded again where it was.
    pub fn listened(&mut self) -> Vec<Effect> {
        let Some(then) = self.listening.take() else {
            return Vec::new();
        };
        if !self.expects_word() || self.heard != then {
            self.silent_turns = 0;
            return Vec::new();
        }
        self.silent_turns = self.silent_turns.saturating_add(1);
        let patience = if self.view.buffering {
            WAITING_TURNS
        } else {
            SILENT_TURNS
        };
        if self.silent_turns < patience {
            return Vec::new();
        }
        if self.reloads < RELOADS {
            self.reloads += 1;
            // A pause the page never answered is still meant.
            return self.load_again(self.asked != Some(false));
        }
        self.silent_turns = 0;
        self.asked = None;
        self.view.paused = true;
        self.fail(ProblemKind::Timeout);
        Vec::new()
    }

    fn expects_word(&self) -> bool {
        self.settled
            && self.view.song.is_some()
            // Without a network there is nothing to wait for; its return loads again.
            && !(self.view.buffering && self.dropped)
            && (!self.view.paused || self.asked.is_some())
    }

    /// Loads the current track again where it is, to be heard or to stay paused.
    fn load_again(&mut self, to_play: bool) -> Vec<Effect> {
        if self.view.elapsed_ms > 0 {
            self.resume = Resume::Going {
                at_ms: self.view.elapsed_ms,
                sought: false,
            };
        }
        self.wants_play = to_play;
        self.holds_pause = !to_play;
        self.navigate()
    }

    /// The time a track that cannot be played stays named is over.
    pub fn skip_due(&mut self, ticket: u64) -> Vec<Effect> {
        // A move made since, or a call that began, leaves things as they are.
        if !self.skipping || ticket != self.skip || self.call.is_quiet() || self.document.is_none()
        {
            return Vec::new();
        }
        self.skipping = false;
        self.wants_play = true;
        vec![Effect::Run(call("next", None))]
    }

    /// The page cannot play `video`. The next one is moved to after a moment, unless there
    /// is none, the track was only brought back paused, or a whole queue has refused.
    fn refuse(&mut self, video: &VideoId) -> Vec<Effect> {
        let silent = self.holds_pause || !matches!(self.resume, Resume::Over);
        self.settled = true;
        self.resume = Resume::Over;
        self.wants_play = false;
        self.view.starting = None;
        self.fail(ProblemKind::Unavailable);
        self.refused = self.refused.saturating_add(1);

        let entries = &self.queue.entries;
        let at = entries
            .iter()
            .position(|entry| entry.video_id == *video)
            .or_else(|| entries.iter().position(|entry| entry.selected));
        let further =
            at.is_some_and(|at| at + 1 < entries.len() || self.view.repeat == Repeat::All);
        if silent || !further || self.refused >= entries.len() {
            return Vec::new();
        }
        self.skip = self.skip.wrapping_add(1);
        self.skipping = true;
        vec![Effect::Skip {
            ticket: self.skip,
            after: SKIP_AFTER,
        }]
    }

    /// Something a person did.
    pub fn command(&mut self, command: Command) -> Vec<Effect> {
        let command = match command {
            Command::Toggle => {
                let playing = match self.view.starting {
                    Some(_) => self.wants_play,
                    None => !self.view.paused,
                };
                if playing {
                    Command::Pause
                } else {
                    Command::Play
                }
            }
            other => other,
        };
        // Whatever the person does, it is their move now.
        self.skipping = false;
        self.unwanted.follow(&command);
        if matches!(
            command,
            Command::Play
                | Command::Pause
                | Command::Next
                | Command::Previous
                | Command::Jump { .. }
        ) {
            self.end_call();
        }
        match command {
            Command::Play => {
                self.holds_pause = false;
                self.wants_play = true;
            }
            // Pause while a track is starting cancels the start.
            Command::Pause if self.view.starting.is_some() || self.wants_play => {
                self.holds_pause = true;
                self.wants_play = false;
                self.view.starting = None;
            }
            // Choosing another track means to hear it.
            Command::Next | Command::Previous | Command::Jump { .. } => self.holds_pause = false,
            _ => {}
        }
        if self.document.is_none() {
            return Vec::new();
        }
        if self.view.ad
            && matches!(
                command,
                Command::Next
                    | Command::SeekTo { .. }
                    | Command::SeekBy { .. }
                    | Command::Jump { .. }
                    | Command::Remove { .. }
                    | Command::Move { .. }
                    | Command::PlayNext { .. }
            )
        {
            return Vec::new();
        }
        self.remember_choice(&command);
        // Only what changes something is answered by the page.
        match command {
            Command::Play if self.view.paused => self.asked = Some(true),
            Command::Pause if !self.view.paused => self.asked = Some(false),
            _ => {}
        }
        let run = |operation, value| vec![Effect::Run(call(operation, value))];
        match command {
            // `Toggle` was turned into one of the first two above.
            Command::Play | Command::Toggle => run("play", None),
            Command::Pause => run("pause", None),
            Command::Next => run("next", None),
            Command::Previous => run("previous", None),
            Command::SeekTo { ms } => run("seekTo", Some(f64::from(ms) / 1000.0)),
            Command::SeekBy { ms } => run("seekBy", Some(f64::from(ms) / 1000.0)),
            Command::SetVolume { level } => self.set_volume(level),
            Command::ToggleMute => run("toggleMute", None),
            Command::ToggleShuffle => run("toggleShuffle", None),
            Command::CycleRepeat => run("cycleRepeat", None),
            Command::Jump { index, video_id } => {
                vec![Effect::Run(on_row("jump", index, &video_id))]
            }
            Command::Remove { index, video_id } => {
                vec![Effect::Run(on_row("remove", index, &video_id))]
            }
            Command::PlayNext { index, video_id } => {
                vec![Effect::Run(on_row("playNext", index, &video_id))]
            }
            Command::Move {
                index,
                video_id,
                to,
            } => vec![Effect::Run(move_row(index, &video_id, to))],
        }
    }

    /// The account rated a track; told on when it is the one that plays. A dislike given to
    /// that one moves past it.
    pub fn rated(&mut self, video: &VideoId, rating: Rating) -> Vec<Effect> {
        if self
            .view
            .song
            .as_ref()
            .is_some_and(|song| song.video_id == *video)
        {
            self.view.rated = Some(rating);
            if rating == Rating::Dislike {
                self.unwanted.chosen = None;
            }
        }
        self.known_rating(video, rating)
    }

    /// Adds tracks to the queue, after the current one or at its end. The page says how it
    /// went; without a queue to add to, that is known at once.
    pub fn enqueue(&mut self, videos: &[VideoId], next: bool) -> Vec<Effect> {
        let total = videos.len();
        let batch = videos.get(..total.min(MAX_ADDED)).unwrap_or_default();
        let ready = self.document.is_some() && !self.view.ad && !self.queue.entries.is_empty();
        if !ready || batch.is_empty() {
            self.tell(QueueEvent::AddFailed);
            return Vec::new();
        }
        vec![Effect::Run(add(batch, next, total))]
    }

    /// What the page says about tracks that were to be added.
    fn added(&mut self, next: bool, added: u32, total: u32) {
        self.tell(if added == 0 {
            QueueEvent::AddFailed
        } else {
            QueueEvent::Added {
                next,
                added: added.min(total),
                total,
            }
        });
    }

    fn tell(&mut self, event: QueueEvent) {
        self.changes = self.changes.wrapping_add(1);
        self.view.queue_change = Some(QueueChange {
            number: self.changes,
            event,
        });
    }

    fn set_volume(&mut self, level: u8) -> Vec<Effect> {
        let level = level.min(MAX_VOLUME);
        self.view.volume = level;
        let mut effects = Vec::new();
        if self.view.muted && level > 0 {
            self.view.muted = false;
            effects.push(Effect::Run(call("unmute", None)));
        }
        effects.push(Effect::Run(call("setVolume", Some(f64::from(level)))));
        effects
    }

    /// A message of the script in the page.
    pub fn report(&mut self, message: PageMessage) -> Vec<Effect> {
        let PageMessage { doc, report } = message;
        if self.replaced.as_ref() == Some(&doc) {
            return Vec::new();
        }
        if matches!(report, Report::Ready) {
            self.spoke();
            self.document = Some(doc);
            self.view.ad = false;
            self.view.buffering = false;
            self.untold = Untold::ALL;
            return self.kept.volume.map_or_else(Vec::new, |level| {
                vec![Effect::Run(call("setVolume", Some(f64::from(level))))]
            });
        }
        if self.document.as_ref() != Some(&doc) {
            return Vec::new();
        }
        self.spoke();
        match report {
            Report::Ready => {}
            Report::Song {
                video_id,
                playlist_id,
                title,
                author,
                seconds,
                artwork,
                video_type,
                owner,
            } => {
                if self.view.ad {
                    return Vec::new();
                }
                let Ok(video_id) = video_id.parse::<VideoId>() else {
                    return Vec::new();
                };
                let playlist_id = playlist_id.and_then(|id| id.parse().ok()).or_else(|| {
                    let target = self.target.as_ref()?;
                    (target.video == video_id)
                        .then(|| target.playlist.clone())
                        .flatten()
                });
                let by_channel =
                    !self.host_as_artist && video_type.as_deref() == Some(PODCAST_EPISODE);
                let artist = match owner {
                    Some(owner) if by_channel && !owner.is_empty() => owner,
                    _ => author,
                };
                return self.song(Song {
                    video_id,
                    playlist_id,
                    title: clean(&title),
                    artist: clean(&artist),
                    artwork: artwork.as_deref().and_then(image_url),
                    duration_ms: seconds.and_then(millis).unwrap_or(0),
                });
            }
            Report::Playback { paused, time } => return self.playback(paused, time),
            Report::Time { time } => {
                self.clock(time);
                self.arrive();
                self.remember_position(false);
            }
            Report::Volume { volume, muted } => {
                if let Some(level) = percent(volume) {
                    self.view.volume = level;
                    self.view.muted = muted;
                    return self.told_volume(muted);
                }
            }
            Report::Queue { offset, rows } => {
                self.keep_queue(offset, rows);
                return self.weed();
            }
            Report::Added { next, added, total } => self.added(next, added, total),
            Report::Removed if self.unwanted.silent > 0 => self.unwanted.silent -= 1,
            Report::Removed => self.tell(QueueEvent::Removed),
            Report::Moved => self.tell(QueueEvent::Moved),
            Report::Repeat { mode } => {
                self.view.repeat = mode;
                return self.told_repeat(mode);
            }
            Report::Shuffle { on } => {
                self.view.shuffle = on;
                return self.told_shuffle(on);
            }
            Report::Ad { on } => self.view.ad = on,
            Report::Buffering { on } => self.view.buffering = on,
            Report::Unavailable { video_id } => {
                if let Ok(video) = video_id.parse::<VideoId>() {
                    return self.refuse(&video);
                }
            }
        }
        Vec::new()
    }

    /// The page said something.
    fn spoke(&mut self) {
        self.heard = self.heard.wrapping_add(1);
        self.asked = None;
    }

    fn playback(&mut self, paused: bool, time: f64) -> Vec<Effect> {
        self.clock(time);
        self.view.paused = paused;
        self.arrive();
        if self.call.is_quiet() && !paused {
            return vec![Effect::Run(call("pause", None))];
        }
        if self.holds_pause {
            if !paused {
                return vec![Effect::Run(call("pause", None))];
            }
            // The track is up, quiet and in its place: from here on the person decides.
            if self.settled && !self.resume.is_going() {
                self.holds_pause = false;
            }
        }
        let passed_over = if paused {
            Vec::new()
        } else {
            self.pass_current()
        };
        // While an unwanted track is still up, the one after it is yet to be told to play.
        if !paused && !self.view.ad && self.unwanted_now().is_none() {
            self.wants_play = false;
        }
        self.remember_position(paused);
        passed_over
    }

    /// Takes the page's queue whole or not at all: dropping one row would move the ones after it.
    fn keep_queue(&mut self, offset: u32, rows: Vec<QueueRow>) {
        if rows.len() > MAX_ROWS {
            return;
        }
        let Some(entries) = rows.into_iter().map(entry).collect() else {
            return;
        };
        let queue = Queue { offset, entries };
        if queue != self.queue {
            self.queue = queue;
            self.queue_revision = self.queue_revision.wrapping_add(1);
        }
    }

    fn song(&mut self, song: Song) -> Vec<Effect> {
        self.settled = true;
        self.view.starting = None;
        let is_new = self
            .view
            .song
            .as_ref()
            .is_none_or(|current| current.video_id != song.video_id);
        if is_new {
            // The one that could not be played is behind.
            self.skipping = false;
            self.refused = 0;
            self.view.rated = None;
            self.view.elapsed_ms = 0;
            self.reloads = 0;
        }
        // Before anything sounds, so that a brought back track is not heard from its start.
        let seek = self.seek_back(&song);
        self.remember_song(&song);
        if let Some(target) = &mut self.target {
            // What plays now is what a reload must bring back.
            target.video = song.video_id.clone();
            target.playlist.clone_from(&song.playlist_id);
        }
        self.view.song = Some(song);
        self.wanted_is_up();
        let passed_over = self.pass_current();
        // A track that is moved past is not told to play.
        let play =
            (passed_over.is_empty() && self.wants_play && !self.holds_pause && self.view.paused)
                .then(|| Effect::Run(call("play", None)));
        let ahead = self.drop_next();
        seek.into_iter()
            .chain(play)
            .chain(passed_over)
            .chain(ahead)
            .collect()
    }

    fn clock(&mut self, seconds: f64) {
        if let Some(ms) = millis(seconds) {
            self.view.elapsed_ms = ms;
        }
    }

    fn fail(&mut self, kind: ProblemKind) {
        // There is nothing left for the end of a call to start.
        if self.view.held {
            self.drop_held();
        }
        self.problems = self.problems.wrapping_add(1);
        self.view.problem = Some(Problem {
            number: self.problems,
            kind,
        });
    }

    fn navigate(&mut self) -> Vec<Effect> {
        let Some(url) = self.target.as_ref().and_then(|target| {
            watch_url(
                &target.video,
                target.playlist.as_ref(),
                target.signed_in,
                self.channel.as_ref(),
            )
        }) else {
            return Vec::new();
        };
        if let Some(document) = self.document.take() {
            self.replaced = Some(document);
        }
        self.load = self.load.wrapping_add(1);
        self.settled = false;
        self.silent_turns = 0;
        self.asked = None;
        self.view.paused = true;
        self.view.ad = false;
        self.view.buffering = false;
        vec![
            Effect::Navigate(url),
            Effect::Watch {
                load: self.load,
                after: PAGE_TIMEOUT,
            },
        ]
    }
}

/// A time of the page as whole milliseconds, `None` when it makes no sense.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "the range is checked first and fits"
)]
fn millis(seconds: f64) -> Option<u32> {
    (0.0..=MAX_SECONDS)
        .contains(&seconds)
        .then(|| (seconds * 1000.0).round() as u32)
}

/// A loudness of the page as a whole percentage.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "the range is checked first and fits"
)]
fn percent(volume: f64) -> Option<u8> {
    (0.0..=f64::from(MAX_VOLUME))
        .contains(&volume)
        .then(|| volume.round() as u8)
}

/// The pages the names under a row lead to: the artists', and the album's.
fn credits(links: Vec<RowLink>) -> (Vec<Credit>, Option<Credit>) {
    let mut artists = Vec::new();
    let mut album = None;
    for link in links.into_iter().take(MAX_LINKS) {
        let Ok(browse_id) = link.browse_id.parse() else {
            continue;
        };
        let credit = Credit {
            name: shortened(&link.name).to_owned(),
            page: BrowseTarget {
                browse_id,
                params: None,
            },
        };
        if link.browse_id.starts_with("MPREb") {
            album = album.or(Some(credit));
        } else if link.browse_id.starts_with("UC") || link.browse_id.starts_with("MPLAUC") {
            artists.push(credit);
        }
    }
    (artists, album)
}

fn entry(row: QueueRow) -> Option<QueueEntry> {
    let (artists, album) = credits(row.links);
    Some(QueueEntry {
        video_id: row.video_id.parse().ok()?,
        title: clean(shortened(&row.title)),
        artist: shortened(&row.artist).to_owned(),
        artists,
        album,
        artwork: row.artwork.as_deref().and_then(image_url),
        length: row.length.map(|length| shortened(&length).to_owned()),
        selected: row.selected,
    })
}

/// The start of a name the page made absurdly long.
fn shortened(name: &str) -> &str {
    let mut end = name.len().min(MAX_NAME);
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    name.get(..end).unwrap_or_default()
}
