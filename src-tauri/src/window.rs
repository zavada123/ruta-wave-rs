//! The app's own window.

use tauri::{App, WebviewWindowBuilder};

use crate::{MAIN_WINDOW, lang};

/// What every window of the app starts `WebView2` with; windows that share one profile must
/// start it alike. The first three features are the ones Tauri switches off by itself, and so
/// is the autoplay; the last two keep `WebView2` from putting a card of its own, under its
/// own name, into Windows' media controls, and from taking the media keys.
pub(crate) const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,HardwareMediaKeyHandling,MediaSessionService --autoplay-policy=no-user-gesture-required";

/// Makes the window as `tauri.conf.json` describes it.
pub(crate) fn create(app: &App) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .ok_or(tauri::Error::WindowNotFound)?;
    WebviewWindowBuilder::from_config(app, config)?
        .additional_browser_args(BROWSER_ARGS)
        .initialization_script(lang::current(app.handle()).script())
        .build()?;
    Ok(())
}
