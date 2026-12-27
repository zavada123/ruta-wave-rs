//! The `RutaWave` desktop app: the Tauri shell and the commands the interface may call.

mod auth;
mod catalog;
mod ipc;
mod memory;
mod player;
mod playlists;
mod settings;

use tauri::{Manager, WindowEvent};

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
            settings::restore(app.handle())?;
            Ok(())
        })
        // Closing the app's own window quits, even with a sign-in window still open.
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW && matches!(event, WindowEvent::CloseRequested { .. })
            {
                player::keep(window.app_handle());
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
}
