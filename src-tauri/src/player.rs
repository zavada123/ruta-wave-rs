//! The window that plays, which nobody sees, and the commands that drive it.
//!
//! It shows the music site itself. A script of the app's own runs in it, reports what plays
//! through [`player_report`], and takes orders as fixed calls. The rules live in
//! `rw-player`; this module only carries them out.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use rw_domain::catalog::{Rating, Token};
use rw_domain::{PageId, PlaylistId, VideoId};
use rw_innertube::Client;
use rw_player::{
    Blocked, Command, Effect, Engine, Kept, PageMessage, Queue, View, is_player_navigation,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::ipc::Channel;
use tauri::webview::{NewWindowResponse, Webview};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::catalog::{ChangeReply, Failure};
use crate::tray::Playing;
use crate::{auth, diary, memory, notify, settings, tray};

/// Label of the player window. Its capability allows it one command, `player_report`.
const PLAYER_WINDOW: &str = "player";

/// The script that runs in the player page, built from `player/`.
const BRIDGE: &str = include_str!("../player/bridge.js");

/// Where the choices and the last track are kept.
pub(crate) const KEPT_FILE: &str = "playback.json";

/// Changes of what is kept are gathered for this long, so that a dragged slider writes once.
const KEEP_AFTER: Duration = Duration::from_secs(1);

/// The player's rules, and who is told when the state changes.
#[derive(Default)]
pub(crate) struct Player(
    Mutex<Shared>,
    /// Held by whoever writes, so that an older state cannot land after a newer one. The
    /// player itself is not held while the disk is waited for.
    Mutex<()>,
);

#[derive(Default)]
struct Shared {
    engine: Engine,
    /// Who is told of the state and the queue, by the label of its window.
    listeners: HashMap<String, Listener>,
    told: Option<View>,
    told_queue: Option<u32>,
    /// The track and whether it is paused, as the tray's menu was last told.
    told_tray: (Option<VideoId>, bool),
    /// Which change of what is kept was last written, and whether a write is on its way.
    written: u32,
    writing: bool,
    /// When a track was last loaded again after the network came back.
    recovered: Option<Instant>,
    /// Whether the player page is being drawn, though nobody sees it.
    drawn: bool,
}

struct Listener {
    states: Channel<View>,
    queues: Channel<Queue>,
}

impl Player {
    /// The player as the last launch left it.
    pub(crate) fn restored(kept: Kept) -> Self {
        let mut shared = Shared::default();
        shared.engine.restore(kept);
        Self(Mutex::new(shared), Mutex::default())
    }
}

impl std::fmt::Debug for Player {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // The channel to the interface has nothing to show.
        f.debug_struct("Player").finish_non_exhaustive()
    }
}

/// What to play.
#[derive(Debug, Deserialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum PlayRequest {
    /// A song or a music video.
    Track {
        /// The track.
        video_id: VideoId,
        /// The list it is picked from.
        playlist_id: Option<PlaylistId>,
    },
    /// A podcast episode, which brings no radio with it.
    Episode {
        /// The track.
        video_id: VideoId,
    },
    /// An album, playlist or mix, from its first track.
    List {
        /// The list.
        playlist_id: PlaylistId,
        /// How to queue it, as a shuffle button says.
        params: Option<Token>,
    },
}

/// What to add to the queue.
#[derive(Debug, Deserialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum EnqueueRequest {
    /// Chosen tracks.
    Tracks {
        /// In the order they are to play.
        video_ids: Vec<VideoId>,
    },
    /// The tracks of an album or a playlist.
    List {
        /// The list.
        playlist_id: PlaylistId,
    },
}

/// Whether a start was taken on.
#[derive(Debug, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PlayReply {
    /// The page is loading it; the state follows.
    Starting,
    /// It cannot be started.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// Sends the state of the player and its queue now and on every change.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands a command its arguments by value"
)]
pub(crate) fn player_subscribe(
    window: WebviewWindow,
    updates: Channel<View>,
    queued: Channel<Queue>,
) {
    let app = window.app_handle().clone();
    let player = app.state::<Player>();
    let mut shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
    // A window that fails here is gone, and is forgotten with the next change.
    let _gone = updates.send(shared.engine.view().clone());
    let _gone = queued.send(shared.engine.queue().0.clone());
    shared.listeners.insert(
        window.label().to_owned(),
        Listener {
            states: updates,
            queues: queued,
        },
    );
    drop(shared);
    // The interface is up, so the last launch's track can be brought back; only the first
    // call does anything. Cookies may not be read from a synchronous command on Windows.
    tauri::async_runtime::spawn(async move { resume(&app) });
}

fn resume(app: &AppHandle) {
    if !settings::current(app).resume_on_start {
        return;
    }
    // Without knowing the account, the track is better left alone.
    let Ok(session) = auth::credentials(app) else {
        return;
    };
    // A failure here means the window could not be made; choosing a track tries again.
    let _gone = apply(app, |engine| engine.resume(session.is_some()));
}

/// Starts something.
#[tauri::command]
pub(crate) async fn player_play(app: AppHandle, request: PlayRequest) -> PlayReply {
    match start(&app, request).await {
        Ok(()) => PlayReply::Starting,
        Err(reason) => PlayReply::Failed { reason },
    }
}

/// A network that comes and goes does not reload the track more often than this.
const RECOVER_APART: Duration = Duration::from_secs(30);

/// The interface saw the network go or come back.
#[tauri::command]
pub(crate) async fn player_network(app: AppHandle, online: bool) {
    let player = app.state::<Player>();
    let lately = player
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .recovered
        .is_some_and(|at| at.elapsed() < RECOVER_APART);
    if online && lately {
        return;
    }
    let mut reloaded = false;
    let _gone = apply(&app, |engine| {
        let effects = engine.network(online);
        reloaded = !effects.is_empty();
        effects
    });
    if reloaded {
        let mut shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
        shared.recovered = Some(Instant::now());
    }
}

/// Plays, pauses, skips and so on.
#[tauri::command]
pub(crate) async fn player_command(app: AppHandle, command: Command) {
    // A failure here means the player window is gone; the next start makes a new one.
    let _gone = apply(&app, |engine| engine.command(command));
}

/// Adds tracks after the current one, or at the end of the queue. The state says how it went
/// once the page has done it.
#[tauri::command]
pub(crate) async fn player_enqueue(
    app: AppHandle,
    request: EnqueueRequest,
    next: bool,
) -> ChangeReply {
    enqueue(&app, request, next).await.into()
}

/// What the script in the player page saw. Only the player window may call this.
///
/// Not `async`, so that reports are handled in the order they arrive. No report ever asks
/// for a window to be made, which a synchronous command must not do on Windows.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands a command its arguments by value"
)]
pub(crate) fn player_report(window: WebviewWindow, message: String) {
    if window.label() != PLAYER_WINDOW {
        return;
    }
    let Some(message) = PageMessage::parse(&message) else {
        return;
    };
    let _gone = apply(window.app_handle(), |engine| engine.report(message));
}

/// Stops playback and drops the page, when the account changes.
pub(crate) fn reset(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(PLAYER_WINDOW) {
        window.destroy()?;
    }
    apply(app, |engine| {
        engine.reset();
        Vec::new()
    })
}

async fn start(app: &AppHandle, request: PlayRequest) -> Result<(), Failure> {
    let session = auth::credentials(app).map_err(|_cause| Failure::Unexpected)?;
    let signed_in = session.is_some();
    let (video, playlist, mix) = match request {
        PlayRequest::Track {
            video_id,
            playlist_id,
        } => (video_id, playlist_id, true),
        PlayRequest::Episode { video_id } => (video_id, None, false),
        PlayRequest::List {
            playlist_id,
            params,
        } => {
            let first = app
                .state::<Client>()
                .first_track(&playlist_id, params.as_ref(), session.as_ref())
                .await?;
            (first, Some(playlist_id), false)
        }
    };
    apply(app, |engine| engine.play(video, playlist, mix, signed_in))
        .map_err(|_cause| Failure::Unexpected)
}

async fn enqueue(app: &AppHandle, request: EnqueueRequest, next: bool) -> Result<(), Failure> {
    let videos = match request {
        EnqueueRequest::Tracks { video_ids } => video_ids,
        EnqueueRequest::List { playlist_id } => {
            let session = auth::credentials(app).map_err(|_cause| Failure::Unexpected)?;
            app.state::<Client>()
                .queue_tracks(&playlist_id, session.as_ref())
                .await?
        }
    };
    apply(app, |engine| engine.enqueue(&videos, next)).map_err(|_cause| Failure::Unexpected)
}

/// What Windows' media card shows.
#[cfg(windows)]
pub(crate) fn now(app: &AppHandle) -> rw_mediacard::Now {
    let player = app.state::<Player>();
    let shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
    card_of(shared.engine.view(), shared.engine.queue().0)
}

#[cfg(windows)]
fn card_of(view: &View, queue: &Queue) -> rw_mediacard::Now {
    let Some(song) = &view.song else {
        return rw_mediacard::Now::default();
    };
    let album = queue
        .entries
        .iter()
        .find(|entry| entry.video_id == song.video_id)
        .and_then(|entry| entry.album.as_ref());
    rw_mediacard::Now {
        track: Some(rw_mediacard::Track {
            title: song.title.clone(),
            artist: song.artist.clone(),
            album: album.map_or_else(String::new, |album| album.name.clone()),
            artwork: song.artwork.clone(),
        }),
        playing: !view.paused,
        position_ms: view.elapsed_ms,
        // The clock is the advertisement's while one plays.
        duration_ms: if view.ad { 0 } else { song.duration_ms },
    }
}

/// What the tray's menu says of the player.
pub(crate) fn playing(app: &AppHandle) -> Playing {
    let player = app.state::<Player>();
    let shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
    playing_of(shared.engine.view())
}

fn playing_of(view: &View) -> Playing {
    Playing {
        track: view
            .song
            .as_ref()
            .map(|song| format!("{} — {}", song.title, song.artist)),
        paused: view.paused,
    }
}

/// What a button outside the app's window asks of the player.
pub(crate) fn command(app: &AppHandle, command: Command) {
    // As `player_command`: without a player window there is nothing to tell.
    let _gone = apply(app, |engine| engine.command(command));
}

/// The account rated a track: the windows that show it are told, and a disliked one that
/// plays is moved past.
pub(crate) fn rated(app: &AppHandle, video_id: &VideoId, rating: Rating) {
    // Without a player window there is nothing to move past.
    let _gone = apply(app, |engine| engine.rated(video_id, rating));
}

/// The site said what the account thinks of a track.
pub(crate) fn known_rating(app: &AppHandle, video_id: &VideoId, rating: Rating) {
    // As above.
    let _gone = apply(app, |engine| engine.known_rating(video_id, rating));
}

/// What is never to be heard has changed.
pub(crate) fn block(app: &AppHandle, blocked: Vec<Blocked>, skip_disliked: bool) {
    // As above.
    let _gone = apply(app, |engine| engine.block(blocked, skip_disliked));
}

/// Pages loaded from now on act as `channel` of the account, or as the personal profile.
pub(crate) fn act_as(app: &AppHandle, channel: Option<PageId>) {
    // Asks nothing of the player page, so there is nothing that can fail.
    let _done = apply(app, |engine| {
        engine.act_as(channel);
        Vec::new()
    });
}

/// Says whether an episode is shown as by its host or by its channel.
pub(crate) fn show_host(app: &AppHandle, wanted: bool) {
    // Asks nothing of the player page, so there is nothing that can fail.
    let _done = apply(app, |engine| {
        engine.show_host(wanted);
        Vec::new()
    });
}

/// A call began or ended.
pub(crate) fn call_changed(app: &AppHandle, on_call: bool, resume_after: bool) {
    // Without a player window there is nothing to pause or to play.
    let _gone = apply(app, |engine| {
        if on_call {
            engine.call_started()
        } else {
            engine.call_ended(resume_after)
        }
    });
}

/// The settings for calls changed: what a call held back stays paused.
pub(crate) fn forget_call(app: &AppHandle, still_pausing: bool) {
    // Asks nothing of the player page, so there is nothing that can fail.
    let _done = apply(app, |engine| {
        engine.forget_call(still_pausing);
        Vec::new()
    });
}

/// Whether `video` can still be announced, some time after it was due.
pub(crate) fn still_news(app: &AppHandle, video_id: &VideoId) -> bool {
    let player = app.state::<Player>();
    let mut shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
    shared.engine.still_news(video_id)
}

/// Changes the engine, tells the interface and does what the engine asks.
fn apply(app: &AppHandle, change: impl FnOnce(&mut Engine) -> Vec<Effect>) -> tauri::Result<()> {
    let (effects, tray, news, rest) = {
        let player = app.state::<Player>();
        let mut shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
        let mut effects = change(&mut shared.engine);
        effects.extend(shared.engine.listen());
        publish(&mut shared);
        if !shared.writing && shared.engine.kept().1 != shared.written {
            shared.writing = true;
            tauri::async_runtime::spawn(write_later(app.clone()));
        }
        let view = shared.engine.view();
        let now = (
            view.song.as_ref().map(|song| song.video_id.clone()),
            view.paused,
        );
        let tray = (now != shared.told_tray).then(|| playing_of(view));
        let sounds = view.song.is_some() && view.starting.is_none() && !view.paused;
        shared.told_tray = now;
        // A page hidden before it ever sounded may never be let to play. One hidden
        // afterwards plays on, and holds no memory for a picture of itself.
        let rest = shared.drawn && sounds;
        let loads = effects
            .iter()
            .any(|effect| matches!(effect, Effect::Navigate(_)));
        shared.drawn = loads || (shared.drawn && !rest);
        (effects, tray, shared.engine.announce(), rest)
    };
    if rest && let Some(window) = app.get_webview_window(PLAYER_WINDOW) {
        // Left drawn, it only costs memory, so what else was asked for still happens.
        let _drawn = AsRef::<Webview>::as_ref(&window).hide();
    }
    #[cfg(windows)]
    crate::mediacard::tell(app);
    // After the lock is given up: a menu call waits for the main thread.
    if let Some(playing) = tray {
        tray::tell(app, &playing);
        #[cfg(windows)]
        crate::thumbbar::tell(app, &playing);
    }
    if let Some(song) = news {
        notify::track(app, song);
    }
    for effect in effects {
        match effect {
            Effect::Navigate(url) => open(app, url)?,
            Effect::Run(script) => {
                if let Some(window) = app.get_webview_window(PLAYER_WINDOW) {
                    window.eval(script)?;
                }
            }
            Effect::Skip { ticket, after } => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(after).await;
                    skip(&app, ticket);
                });
            }
            Effect::Listen { after } => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(after).await;
                    listened(&app);
                });
            }
            Effect::Watch { load, after } => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(after).await;
                    expire(&app, load);
                });
            }
        }
    }
    Ok(())
}

async fn write_later(app: AppHandle) {
    tokio::time::sleep(KEEP_AFTER).await;
    let player = app.state::<Player>();
    player
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .writing = false;
    write(&app);
}

/// Writes what is kept, with the place in the track as it is now. For quitting.
pub(crate) fn keep(app: &AppHandle) {
    let player = app.state::<Player>();
    player
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .engine
        .keep_position();
    write(app);
}

fn write(app: &AppHandle) {
    let player = app.state::<Player>();
    let _turn = player.1.lock().unwrap_or_else(PoisonError::into_inner);
    let (kept, change) = {
        let shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (kept, change) = shared.engine.kept();
        if change == shared.written {
            return;
        }
        (kept.clone(), change)
    };
    // A failed write is tried again with the next change.
    if memory::write(app, KEPT_FILE, &kept).is_ok() {
        player
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .written = change;
    }
}

/// A track that cannot be played has been named long enough.
fn skip(app: &AppHandle, ticket: u64) {
    let _gone = apply(app, |engine| engine.skip_due(ticket));
}

/// The page load `load` had its time. A function of its own, because a closure inside the
/// generic `apply` would make the compiler instantiate it without end.
fn expire(app: &AppHandle, load: u64) {
    let _gone = apply(app, |engine| {
        let effects = engine.timed_out(load);
        if !effects.is_empty() {
            diary::note("player: a page did not load in time, tried again");
        }
        effects
    });
}

/// Its own function, as the one above.
fn listened(app: &AppHandle) {
    let _gone = apply(app, |engine| {
        let effects = engine.listened();
        if !effects.is_empty() {
            diary::note("player: the page fell silent, loaded again");
        }
        effects
    });
}

/// Tells the windows what changed. The queue goes apart from the state, which changes many
/// times a second.
fn publish(shared: &mut Shared) {
    let (queue, revision) = shared.engine.queue();
    if shared.told_queue != Some(revision) {
        shared
            .listeners
            .retain(|_, listener| listener.queues.send(queue.clone()).is_ok());
        shared.told_queue = Some(revision);
    }
    let view = shared.engine.view();
    if shared.told.as_ref() != Some(view) {
        shared
            .listeners
            .retain(|_, listener| listener.states.send(view.clone()).is_ok());
        shared.told = Some(view.clone());
    }
}

/// Loads `url` in the player window, making the window first if need be.
fn open(app: &AppHandle, url: Url) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(PLAYER_WINDOW) {
        // The new page is drawn until it sounds, as the first one was.
        AsRef::<Webview>::as_ref(&window).show()?;
        return window.navigate(url);
    }
    WebviewWindowBuilder::new(app, PLAYER_WINDOW, WebviewUrl::External(url))
        .title("RutaWave")
        // Wide enough for the site's full player bar, whose buttons the script presses.
        .inner_size(1100.0, 700.0)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .additional_browser_args(crate::window::BROWSER_ARGS)
        .initialization_script(BRIDGE)
        .on_navigation(is_player_navigation)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .build()?;
    Ok(())
}
