//! The previous, play and next buttons under the window's thumbnail on the task bar, where
//! macOS has its menu in the Dock. The calls Windows asks for are in `rw-thumbbar`.

use rw_player::Command;
use rw_thumbbar::{Button, Shown, Tips};
use tauri::{AppHandle, Manager};

use crate::tray::Playing;
use crate::{MAIN_WINDOW, lang, player};

/// Puts the buttons there. Only on the main thread, once the window is made.
pub(crate) fn setup(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let Ok(handle) = window.hwnd() else {
        return;
    };
    let language = lang::current(app);
    let words = |ukrainian, english| language.pick(ukrainian, english).to_owned();
    let tips = Tips {
        previous: words("Попередній", "Previous"),
        play: words("Відтворити", "Play"),
        pause: words("Пауза", "Pause"),
        next: words("Наступний", "Next"),
    };
    let pressed = app.clone();
    let attached = rw_thumbbar::attach(handle.0.expose_provenance(), tips, move |button| {
        let command = match button {
            Button::Previous => Command::Previous,
            Button::Toggle => Command::Toggle,
            Button::Next => Command::Next,
        };
        // Not while the window is still handling the press.
        let app = pressed.clone();
        tauri::async_runtime::spawn(async move { player::command(&app, command) });
    });
    // Without the buttons the window is as usable as before.
    if attached.is_ok() {
        tell(app, &player::playing(app));
    }
}

/// Brings the buttons in step with the player.
pub(crate) fn tell(app: &AppHandle, playing: &Playing) {
    let has_track = playing.track.is_some();
    let shown = Shown {
        has_track,
        playing: has_track && !playing.paused,
    };
    // The buttons belong to the window's thread. This fails only while the app is closing.
    let _gone = app.run_on_main_thread(move || rw_thumbbar::show(shown));
}
