//! The icon by the clock: a left click on it brings the window up, a right one opens its menu.
//!
//! Menu calls wait for the main thread, so no lock that the main thread takes may be held
//! while one is made.

use std::sync::{Mutex, PoisonError};

use rw_player::Command;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::{lang, mini, player, settings, show_main};

const ID: &str = "tray";
/// Longer names would make the menu as wide as the screen.
const MAX_NAME: usize = 64;

/// What the menu says of the player.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Playing {
    /// The current track and who made it.
    pub(crate) track: Option<String>,
    pub(crate) paused: bool,
}

/// The entries that change with the player.
#[derive(Clone)]
struct Items {
    track: MenuItem<Wry>,
    toggle: MenuItem<Wry>,
    previous: MenuItem<Wry>,
    next: MenuItem<Wry>,
}

#[derive(Default)]
struct Tray(Mutex<Option<Items>>);

/// For the start of the app, before the icon is shown.
pub(crate) fn setup(app: &AppHandle) {
    app.manage(Tray::default());
}

/// Puts the icon there or takes it away.
pub(crate) fn set(app: &AppHandle, shown: bool) -> tauri::Result<()> {
    if !shown {
        app.remove_tray_by_id(ID);
        *items(app) = None;
        return Ok(());
    }
    if app.tray_by_id(ID).is_some() {
        return Ok(());
    }
    let language = lang::current(app);
    let words = |ukrainian, english| language.pick(ukrainian, english);
    let entry = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let built = Items {
        track: entry("track", words("Нічого не грає", "Not playing"))?,
        toggle: entry("toggle", words("Відтворити", "Play"))?,
        previous: entry("previous", words("Попередній", "Previous"))?,
        next: entry("next", words("Наступний", "Next"))?,
    };
    built.track.set_enabled(false)?;
    let menu = Menu::with_items(
        app,
        &[
            &built.track,
            &PredefinedMenuItem::separator(app)?,
            &built.toggle,
            &built.previous,
            &built.next,
            &PredefinedMenuItem::separator(app)?,
            &entry("mini", words("Міні-плеєр", "Mini player"))?,
            &entry("show", words("Показати RutaWave", "Show RutaWave"))?,
            &entry(
                "updates",
                words("Перевірити оновлення…", "Check for updates…"),
            )?,
            &entry("quit", words("Вийти з RutaWave", "Quit RutaWave"))?,
        ],
    )?;
    let mut builder = TrayIconBuilder::with_id(ID)
        .tooltip("RutaWave")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => player::command(app, Command::Toggle),
            "previous" => player::command(app, Command::Previous),
            "next" => player::command(app, Command::Next),
            "mini" => {
                // Not here on the main thread, where making a window deadlocks on Windows.
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    // Failing to make it leaves the menu to ask again.
                    let _gone = mini::show(&app);
                });
            }
            "show" => show_main(app),
            "updates" => settings::show_updates(app),
            "quit" => crate::quit(app),
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = icon.app_handle();
                if settings::current(app).tray_click_toggles {
                    player::command(app, Command::Toggle);
                } else {
                    show_main(app);
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    *items(app) = Some(built);
    tell(app, &player::playing(app));
    Ok(())
}

/// Brings the menu in step with the player. A menu that is gone needs nothing.
pub(crate) fn tell(app: &AppHandle, playing: &Playing) {
    // Cloned out, so that the lock is not held over the calls.
    let Some(items) = items(app).clone() else {
        return;
    };
    let has_track = playing.track.is_some();
    let language = lang::current(app);
    let name = playing.track.as_deref().map_or_else(
        || language.pick("Нічого не грає", "Not playing").to_owned(),
        label,
    );
    let toggle = if has_track && !playing.paused {
        language.pick("Пауза", "Pause")
    } else {
        language.pick("Відтворити", "Play")
    };
    // These fail only while the app is closing.
    let _gone = items
        .track
        .set_text(name)
        .and_then(|()| items.toggle.set_text(toggle))
        .and_then(|()| items.toggle.set_enabled(has_track))
        .and_then(|()| items.previous.set_enabled(has_track))
        .and_then(|()| items.next.set_enabled(has_track));
}

fn items(app: &AppHandle) -> std::sync::MutexGuard<'_, Option<Items>> {
    app.state::<Tray>()
        .inner()
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

/// A name as a menu shows it: cut when very long, and with `&` kept from marking a shortcut.
fn label(name: &str) -> String {
    let mut short: String = name.chars().take(MAX_NAME).collect();
    if short.len() < name.len() {
        short.push('…');
    }
    short.replace('&', "&&")
}

#[cfg(test)]
mod tests {
    use super::{MAX_NAME, label};

    #[test]
    fn a_name_keeps_its_ampersands_and_is_cut_when_very_long() {
        assert_eq!(label("Simon & Garfunkel"), "Simon && Garfunkel");
        let long = "я".repeat(MAX_NAME + 5);
        assert_eq!(label(&long).chars().count(), MAX_NAME + 1);
    }
}
