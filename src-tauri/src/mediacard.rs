//! The track in Windows' media controls, and the keys of the keyboard and of headphones. The
//! calls Windows asks for are in `rw-mediacard`.

use rw_mediacard::{Asked, MediaCard};
use rw_player::Command;
use tauri::{AppHandle, Manager};

use crate::{MAIN_WINDOW, player};

/// Puts the card there. Only on the main thread, once the window is made.
pub(crate) fn setup(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let Ok(handle) = window.hwnd() else {
        return;
    };
    let pressed = app.clone();
    let attached = MediaCard::attach(handle.0.expose_provenance(), move |asked| {
        let command = match asked {
            Asked::Play => Command::Play,
            Asked::Pause => Command::Pause,
            Asked::Next => Command::Next,
            Asked::Previous => Command::Previous,
            Asked::Seek(ms) => Command::SeekTo { ms },
        };
        player::command(&pressed, command);
    });
    // Without the card the app is as usable as before, only without the media keys.
    if let Ok(card) = attached {
        app.manage(card);
        tell(app);
    }
}

/// Brings the card in step with the player.
pub(crate) fn tell(app: &AppHandle) {
    if let Some(card) = app.try_state::<MediaCard>() {
        // A card that lags behind is no reason to disturb the music.
        let _gone = card.show(&player::now(app));
    }
}
