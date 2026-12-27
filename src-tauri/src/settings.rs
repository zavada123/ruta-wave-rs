//! The choices of the settings window, and that window itself.
//!
//! They are kept here and not by the interface: signing out clears everything the web view
//! stores, and the choices have to outlive it.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use auto_launch::{AutoLaunch, AutoLaunchBuilder, WindowsEnableMode};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use specta::Type;
use tauri::ipc::Channel;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::lang::{self, LanguageChoice};
use crate::{MAIN_WINDOW, memory, player, tray};

/// Label of the settings window, which has a capability of its own.
const SETTINGS_WINDOW: &str = "settings";

const FILE: &str = "settings.json";

/// The page the app opens on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum OpeningPage {
    /// Where it was left.
    #[default]
    LastPage,
    Home,
    Explore,
    Library,
    Podcasts,
}

/// Everything the settings window sets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a switch of its own in the window, and none depends on another's value"
)]
pub(crate) struct Settings {
    /// Takes effect at the next start.
    pub(crate) language: LanguageChoice,
    pub(crate) opening_page: OpeningPage,
    pub(crate) always_on_top: bool,
    /// Whether the last track comes back, paused, at launch.
    pub(crate) resume_on_start: bool,
    pub(crate) show_dislike_button: bool,
    /// Whether an episode is shown as by its host, not by the channel that owns it.
    pub(crate) podcast_host_as_artist: bool,
    /// Whether there is an icon by the clock; with one, closing the window leaves music on.
    pub(crate) tray: bool,
    /// Whether a left click on that icon plays and pauses, instead of opening its menu.
    pub(crate) tray_click_toggles: bool,
    /// Whether the window has no button on the task bar. Only with the tray icon.
    pub(crate) hide_from_taskbar: bool,
    /// Whether the app starts when the person signs in to Windows. Windows keeps this one:
    /// it can be turned off there too.
    pub(crate) open_at_login: bool,
    /// Whether a note tells of the next track while the app is not in front.
    pub(crate) notify: bool,
    /// Whether the window takes its colours from the cover of the current track.
    pub(crate) artwork_colors: bool,
    /// Whether each word of a song's text lights up as it is sung.
    pub(crate) karaoke: bool,
    /// Whether releases are looked at once a day.
    pub(crate) check_updates: bool,
    /// Whether a note tells of a new release while the app is not in front.
    pub(crate) notify_updates: bool,
    /// Whether unfinished releases are offered too.
    pub(crate) beta_updates: bool,
    /// Whether another app's call pauses the music.
    pub(crate) pause_during_calls: bool,
    /// Whether it plays again after the call, if the pause was the app's own.
    pub(crate) resume_after_call: bool,
    /// Apps whose use of the microphone is no call, as Windows names them.
    pub(crate) call_exceptions: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: LanguageChoice::System,
            opening_page: OpeningPage::LastPage,
            always_on_top: false,
            resume_on_start: true,
            show_dislike_button: true,
            podcast_host_as_artist: false,
            tray: false,
            tray_click_toggles: false,
            hide_from_taskbar: false,
            open_at_login: false,
            notify: true,
            artwork_colors: true,
            karaoke: false,
            check_updates: true,
            notify_updates: true,
            beta_updates: false,
            pause_during_calls: true,
            resume_after_call: true,
            call_exceptions: Vec::new(),
        }
    }
}

#[derive(Default)]
struct Shared {
    settings: Settings,
    /// Who is told of a change, by the label of its window.
    listeners: HashMap<String, Channel<Settings>>,
}

struct Store(Mutex<Shared>);

/// What the file holds over the defaults: an older version wrote fewer choices.
fn saved(written: Map<String, Value>) -> Settings {
    let Ok(Value::Object(mut all)) = serde_json::to_value(Settings::default()) else {
        return Settings::default();
    };
    all.extend(written);
    serde_json::from_value(Value::Object(all)).unwrap_or_default()
}

/// The language the settings ask for, read before they are loaded.
pub(crate) fn saved_language(app: &AppHandle) -> LanguageChoice {
    saved(memory::read(app, FILE)).language
}

/// Loads the settings and puts them into effect. For the start of the app.
pub(crate) fn restore(app: &AppHandle) -> tauri::Result<()> {
    let mut settings = saved(memory::read(app, FILE));
    settings.open_at_login = opens_at_login(app);
    app.manage(Store(Mutex::new(Shared {
        settings: settings.clone(),
        listeners: HashMap::new(),
    })));
    put_into_effect(app, &settings)
}

/// The settings as they are now.
pub(crate) fn current(app: &AppHandle) -> Settings {
    let store = app.state::<Store>();
    let shared = store.0.lock().unwrap_or_else(PoisonError::into_inner);
    shared.settings.clone()
}

/// Sends the settings now and on every change.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands a command its arguments by value"
)]
pub(crate) fn settings_subscribe(window: WebviewWindow, settings: Channel<Settings>) {
    let store = window.state::<Store>();
    let mut shared = store.0.lock().unwrap_or_else(PoisonError::into_inner);
    shared.settings.open_at_login = opens_at_login(window.app_handle());
    // A window that fails here is gone, and is forgotten with the next change.
    let _gone = settings.send(shared.settings.clone());
    shared.listeners.insert(window.label().to_owned(), settings);
}

/// Replaces the settings. Answers whether they will still be there at the next launch.
#[tauri::command]
pub(crate) async fn settings_set(app: AppHandle, mut settings: Settings) -> bool {
    let registered = open_at_login(&app, &mut settings.open_at_login);
    // What cannot be done now, such as to a window that is closing, is done at the next start.
    let _gone = put_into_effect(&app, &settings);
    let before = current(&app);
    if before.pause_during_calls != settings.pause_during_calls
        || before.call_exceptions != settings.call_exceptions
    {
        player::forget_call(&app, settings.pause_during_calls);
    }
    let store = app.state::<Store>();
    let mut shared = store.0.lock().unwrap_or_else(PoisonError::into_inner);
    shared.settings.clone_from(&settings);
    shared
        .listeners
        .retain(|_, listener| listener.send(settings.clone()).is_ok());
    memory::write(&app, FILE, &settings).is_ok() && registered
}

/// The entry under which Windows starts the app at sign-in, for this person only. The
/// uninstaller removes the entry of this name.
fn autostart(app: &AppHandle) -> Option<AutoLaunch> {
    let program = std::env::current_exe().ok()?;
    AutoLaunchBuilder::new()
        .set_app_name(&app.package_info().name)
        .set_app_path(program.to_str()?)
        .set_windows_enable_mode(WindowsEnableMode::CurrentUser)
        .build()
        .ok()
}

fn opens_at_login(app: &AppHandle) -> bool {
    autostart(app).is_some_and(|entry| entry.is_enabled().unwrap_or(false))
}

/// Registers or removes the start at sign-in when `wanted` differs from what Windows has, and
/// leaves in `wanted` what Windows has after that. Answers whether the change was made.
fn open_at_login(app: &AppHandle, wanted: &mut bool) -> bool {
    if opens_at_login(app) == *wanted {
        return true;
    }
    let done = autostart(app).is_some_and(|entry| {
        if *wanted {
            entry.enable().is_ok()
        } else {
            entry.disable().is_ok()
        }
    });
    *wanted = opens_at_login(app);
    done
}

/// Opens the settings window, or brings it to the front.
#[tauri::command]
pub(crate) async fn open_settings(app: AppHandle) -> bool {
    show(&app, "").is_ok()
}

/// Opens the settings on the updates, which look for a new release at once.
pub(crate) fn show_updates(app: &AppHandle) {
    let app = app.clone();
    // Not on the main thread, where making a window deadlocks on Windows.
    tauri::async_runtime::spawn(async move {
        // A window that is there is told; a new one reads it as it starts. Failing to make
        // one leaves the menu to ask again.
        let _gone = match app.get_webview_window(SETTINGS_WINDOW) {
            Some(window) => window
                .eval("window.dispatchEvent(new Event('rw-check-updates'))")
                .and_then(|()| show(&app, "")),
            None => show(&app, "window.__rwCheckUpdates = true;"),
        };
    });
}

fn show(app: &AppHandle, script: &str) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(SETTINGS_WINDOW) {
        window.unminimize()?;
        return window.set_focus();
    }
    let mut builder =
        WebviewWindowBuilder::new(app, SETTINGS_WINDOW, WebviewUrl::App("index.html".into()))
            .title(lang::current(app).pick("Налаштування", "Settings"))
            .initialization_script(lang::current(app).script())
            .initialization_script(script)
            .inner_size(480.0, 600.0)
            .resizable(false)
            .maximizable(false)
            .center()
            .browser_accelerator_keys(false)
            .additional_browser_args(crate::window::BROWSER_ARGS)
            .disable_drag_drop_handler()
            .on_new_window(|_, _| NewWindowResponse::Deny);
    // Owned by the main window, so that it does not slip behind one that is kept on top.
    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        builder = builder.parent(&main)?;
    }
    builder.build()?;
    Ok(())
}

/// Does what the settings ask of the app's window and of the tray.
fn put_into_effect(app: &AppHandle, settings: &Settings) -> tauri::Result<()> {
    player::show_host(app, settings.podcast_host_as_artist);
    tray::set(app, settings.tray, settings.tray_click_toggles)?;
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return Ok(());
    };
    window.set_always_on_top(settings.always_on_top)?;
    window.set_skip_taskbar(settings.tray && settings.hide_from_taskbar)?;
    // Without the icon there is no way back to a window that was put away.
    if !settings.tray && !window.is_visible()? {
        window.show()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{OpeningPage, Settings, saved};

    fn written(value: &serde_json::Value) -> Settings {
        saved(value.as_object().cloned().unwrap_or_default())
    }

    #[test]
    fn choices_that_an_older_file_lacks_keep_their_defaults() {
        let settings = written(&json!({ "openingPage": "library" }));
        assert_eq!(settings.opening_page, OpeningPage::Library);
        assert!(settings.resume_on_start);
    }

    #[test]
    fn a_file_that_makes_no_sense_counts_as_none() {
        assert_eq!(
            written(&json!({ "openingPage": "elsewhere", "alwaysOnTop": true })),
            Settings::default()
        );
    }
}
