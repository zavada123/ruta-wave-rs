//! The window that plays, which nobody sees, and the commands that drive it.
//!
//! It shows the music site itself. A script of the app's own runs in it, reports what plays
//! through [`player_report`], and takes orders as fixed calls. The rules live in
//! `rw-player`; this module only carries them out.

use std::sync::{Mutex, PoisonError};

use rw_domain::catalog::Token;
use rw_domain::{PlaylistId, VideoId};
use rw_innertube::Client;
use rw_player::{Command, Effect, Engine, PageMessage, Queue, View, is_player_navigation};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::ipc::Channel;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::auth;
use crate::catalog::{ChangeReply, Failure};

/// Label of the player window. Its capability allows it one command, `player_report`.
const PLAYER_WINDOW: &str = "player";

/// The script that runs in the player page, built from `player/`.
const BRIDGE: &str = include_str!("../player/bridge.js");

/// The player's rules, and who is told when the state changes.
#[derive(Default)]
pub(crate) struct Player(Mutex<Shared>);

#[derive(Default)]
struct Shared {
    engine: Engine,
    listener: Option<Channel<View>>,
    told: Option<View>,
    queue_listener: Option<Channel<Queue>>,
    told_queue: Option<u32>,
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
pub(crate) fn player_subscribe(app: AppHandle, updates: Channel<View>, queued: Channel<Queue>) {
    let player = app.state::<Player>();
    let mut shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
    shared.listener = Some(updates);
    shared.told = None;
    shared.queue_listener = Some(queued);
    shared.told_queue = None;
    publish(&mut shared);
}

/// Starts something.
#[tauri::command]
pub(crate) async fn player_play(app: AppHandle, request: PlayRequest) -> PlayReply {
    match start(&app, request).await {
        Ok(()) => PlayReply::Starting,
        Err(reason) => PlayReply::Failed { reason },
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

/// Changes the engine, tells the interface and does what the engine asks.
fn apply(app: &AppHandle, change: impl FnOnce(&mut Engine) -> Vec<Effect>) -> tauri::Result<()> {
    let effects = {
        let player = app.state::<Player>();
        let mut shared = player.0.lock().unwrap_or_else(PoisonError::into_inner);
        let effects = change(&mut shared.engine);
        publish(&mut shared);
        effects
    };
    for effect in effects {
        match effect {
            Effect::Navigate(url) => open(app, url)?,
            Effect::Run(script) => {
                if let Some(window) = app.get_webview_window(PLAYER_WINDOW) {
                    window.eval(script)?;
                }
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

/// The page load `load` had its time. A function of its own, because a closure inside the
/// generic `apply` would make the compiler instantiate it without end.
fn expire(app: &AppHandle, load: u64) {
    let _gone = apply(app, |engine| engine.timed_out(load));
}

fn publish(shared: &mut Shared) {
    publish_queue(shared);
    let view = shared.engine.view();
    if shared.told.as_ref() == Some(view) {
        return;
    }
    let view = view.clone();
    if let Some(listener) = &shared.listener
        && listener.send(view.clone()).is_ok()
    {
        shared.told = Some(view);
    }
}

/// The queue goes apart from the state, which changes many times a second.
fn publish_queue(shared: &mut Shared) {
    let (queue, revision) = shared.engine.queue();
    if shared.told_queue == Some(revision) {
        return;
    }
    if let Some(listener) = &shared.queue_listener
        && listener.send(queue.clone()).is_ok()
    {
        shared.told_queue = Some(revision);
    }
}

/// Loads `url` in the player window, making the window first if need be.
fn open(app: &AppHandle, url: Url) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(PLAYER_WINDOW) {
        return window.navigate(url);
    }
    WebviewWindowBuilder::new(app, PLAYER_WINDOW, WebviewUrl::External(url))
        .title("RutaWave")
        // Wide enough for the site's full player bar, whose buttons the script presses.
        .inner_size(1100.0, 700.0)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .initialization_script(BRIDGE)
        .on_navigation(is_player_navigation)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .build()?;
    Ok(())
}
