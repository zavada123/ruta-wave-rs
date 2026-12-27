//! The mini player: a small window that stays over the others.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::{lang, show_main};

/// Label of the mini player's window, which has a capability of its own.
pub(crate) const MINI_WINDOW: &str = "mini";

/// Opens the mini player, or brings it to the front.
#[tauri::command]
pub(crate) async fn open_mini_player(app: AppHandle) -> bool {
    show(&app).is_ok()
}

/// Closes the mini player.
#[tauri::command]
pub(crate) async fn close_mini_player(app: AppHandle) {
    if let Some(window) = app.get_webview_window(MINI_WINDOW) {
        // A window that is already going needs nothing.
        let _gone = window.close();
    }
}

/// Brings the app's own window to the front.
#[tauri::command]
pub(crate) async fn show_main_window(app: AppHandle) {
    show_main(&app);
}

/// Makes the window. Not to be called on the main thread, where Windows would deadlock.
pub(crate) fn show(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(MINI_WINDOW) {
        window.unminimize()?;
        return window.set_focus();
    }
    WebviewWindowBuilder::new(app, MINI_WINDOW, WebviewUrl::App("index.html".into()))
        .title("RutaWave")
        .initialization_script(lang::current(app).script())
        .inner_size(320.0, 96.0)
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .always_on_top(true)
        .browser_accelerator_keys(false)
        .additional_browser_args(crate::window::BROWSER_ARGS)
        .disable_drag_drop_handler()
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    Ok(())
}
