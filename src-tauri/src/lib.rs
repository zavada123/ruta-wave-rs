//! The `RutaWave` desktop app: the Tauri shell and the commands the interface may call.

mod auth;
mod catalog;
mod ipc;
mod memory;
mod player;
mod playlists;
mod settings;
mod tray;

use tauri::{AppHandle, Manager, WindowEvent};

/// Label of the app's own window, as in `tauri.conf.json`.
const MAIN_WINDOW: &str = "main";

/// Builds the app and runs it until its last window closes.
///
/// # Errors
///
/// Returns Tauri's error when the app cannot start, for example without a web view runtime.
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .invoke_handler(ipc::builder().invoke_handler())
        .setup(|app| {
            app.manage(catalog::client()?);
            app.manage(player::Player::restored(memory::read(
                app.handle(),
                player::KEPT_FILE,
            )));
            tray::setup(app.handle());
            settings::restore(app.handle())?;
            Ok(())
        })
        // Closing the app's own window quits, even with a sign-in window still open; with an
        // icon in the tray the music plays on and the window is only put away.
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW
                && let WindowEvent::CloseRequested { api, .. } = event
            {
                if settings::current(window.app_handle()).tray {
                    api.prevent_close();
                    // Failing to hide leaves the window where it can be closed again.
                    let _gone = window.hide();
                } else {
                    quit(window.app_handle());
                }
            }
        })
        .run(tauri::generate_context!())
}

/// Brings the app's window back, from the tray.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        // These fail only while the app is closing.
        let _gone = window
            .show()
            .and_then(|()| window.unminimize())
            .and_then(|()| window.set_focus());
    }
}

/// Saves what is kept and ends the app.
fn quit(app: &AppHandle) {
    player::keep(app);
    app.exit(0);
}
