//! The `RutaWave` desktop app: the Tauri shell and the commands the interface may call.

mod account;
mod auth;
mod calls;
mod catalog;
mod closing;
mod diary;
mod ipc;
mod lang;
mod links;
#[cfg(windows)]
mod mediacard;
mod memory;
mod mini;
mod notify;
mod player;
mod playlists;
mod settings;
mod theme;
#[cfg(windows)]
mod thumbbar;
mod tray;
mod updates;
mod window;

use std::path::Path;

use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_window_state::StateFlags;

/// Label of the app's own window, as in `tauri.conf.json`.
const MAIN_WINDOW: &str = "main";

/// Builds the app and runs it until its last window closes.
///
/// # Errors
///
/// Returns Tauri's error when the app cannot start, for example without a web view runtime.
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        // First, so that a second start gets no further than showing the first one.
        .plugin(tauri_plugin_single_instance::init(
            |app, arguments, cwd| match links::asked(&arguments, Path::new(&cwd)) {
                Some(link) => links::open(app, link),
                None => show_main(app),
            },
        ))
        .manage(links::Links::default())
        .manage(closing::Closing::default())
        .manage(account::Expiry::default())
        .manage(updates::Updates::default())
        // Where the app's window and the mini player were left, and how large. Not whether
        // they were shown: one put away in the tray must still appear at the next start.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_filter(|label| label == MAIN_WINDOW || label == mini::MINI_WINDOW)
                .build(),
        )
        .invoke_handler(ipc::builder().invoke_handler())
        .setup(|app| {
            diary::open(app.handle());
            // Settled before anything that shows or asks for words.
            let language = lang::resolve(settings::saved_language(app.handle()));
            app.manage(language);
            let refused = app.handle().clone();
            app.manage(
                catalog::client(language.code())?.on_rejected(move |credentials| {
                    account::rejected(&refused, credentials);
                }),
            );
            app.manage(player::Player::restored(memory::read(
                app.handle(),
                player::KEPT_FILE,
            )));
            tray::setup(app.handle());
            account::restore(app.handle());
            // After what its page asks for is there, and before the settings, which shape it.
            window::create(app)?;
            #[cfg(windows)]
            thumbbar::setup(app.handle());
            #[cfg(windows)]
            mediacard::setup(app.handle());
            settings::restore(app.handle())?;
            calls::watch(app.handle());
            updates::watch(app.handle());
            // The link the app was started with, if it was started with one.
            let arguments: Vec<String> = std::env::args_os()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect();
            if let Some(link) = links::asked(&arguments, Path::new(".")) {
                links::open(app.handle(), link);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let WindowEvent::CloseRequested { api, .. } = event else {
                return;
            };
            let app = window.app_handle();
            let tray = settings::current(app).tray;
            match window.label() {
                // Closing the app's own window quits, even with a sign-in window still open.
                // With an icon in the tray or the mini player up, there is a way back: the
                // music plays on and the window is only put away.
                MAIN_WINDOW => {
                    if tray || app.get_webview_window(mini::MINI_WINDOW).is_some() {
                        api.prevent_close();
                        // Failing to hide leaves the window where it can be closed again.
                        let _gone = window.hide();
                    } else {
                        // The page stays until it has sent what waits.
                        api.prevent_close();
                        quit(app);
                    }
                }
                // Without the icon, the app's window is all that would be left to come back to.
                mini::MINI_WINDOW if !tray => show_main(app),
                _ => {}
            }
        })
        .run(tauri::generate_context!())
}

/// Brings the app's window back, from the tray, a notification or a second start.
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
    closing::exit(app);
}
