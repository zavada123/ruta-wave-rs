//! The note Windows shows when another track begins while the app is not in front.

use std::path::PathBuf;
use std::time::Duration;

use rw_innertube::{Client, Picture};
use rw_player::Song;
use tauri::{AppHandle, Manager};

use crate::{player, settings};

/// The note does not wait longer than this for the cover; it comes without one instead.
const COVER_WAIT: Duration = Duration::from_secs(2);

/// Whether Windows itself keeps the app's notes from being shown.
#[tauri::command]
pub(crate) async fn notifications_blocked(app: AppHandle) -> bool {
    blocked(&app)
}

/// Opens the page of Windows' settings where notes are allowed.
#[tauri::command]
pub(crate) async fn open_notification_settings() {
    // Without it the words on the settings window still say what to look for.
    let _opened = tauri_plugin_opener::open_url("ms-settings:notifications", None::<&str>);
}

#[cfg(windows)]
fn blocked(app: &AppHandle) -> bool {
    // Before the first note Windows may know nothing of the app and answer with an error.
    toast::blocked(&app.config().identifier).unwrap_or(false)
}

#[cfg(not(windows))]
fn blocked(_app: &AppHandle) -> bool {
    false
}

/// Tells of `song`, if the person wants that and is not looking at the app.
pub(crate) fn track(app: &AppHandle, song: Song) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move { announce(&app, song).await });
}

async fn announce(app: &AppHandle, song: Song) {
    if !wanted(app) {
        return;
    }
    let cover = match &song.artwork {
        Some(address) => {
            let client = app.state::<Client>();
            tokio::time::timeout(COVER_WAIT, client.picture(address))
                .await
                .ok()
                .and_then(Result::ok)
        }
        None => None,
    };
    // What held when the download began may not hold now. Nothing is awaited after this, so
    // an older note cannot write its cover over a newer one.
    if !player::still_news(app, &song.video_id) || !wanted(app) {
        return;
    }
    let cover = cover.and_then(|picture| save(app, &picture));
    let clicked = app.clone();
    // One note for all tracks: the next takes the place of this one.
    tell(app, "track", &song.title, &song.artist, cover, move || {
        crate::show_main(&clicked);
    });
}

/// Whether there is to be a note at all.
fn wanted(app: &AppHandle) -> bool {
    settings::current(app).notify && !in_front(app)
}

/// Whether the person is looking at the app.
pub(crate) fn in_front(app: &AppHandle) -> bool {
    app.webview_windows()
        .values()
        .any(|window| window.is_focused().unwrap_or(false))
}

/// Windows takes the picture of a note from a file.
fn save(app: &AppHandle, picture: &Picture) -> Option<PathBuf> {
    let folder = app.path().app_cache_dir().ok()?;
    std::fs::create_dir_all(&folder).ok()?;
    let file = folder.join(format!("cover.{}", picture.extension));
    std::fs::write(&file, &picture.bytes).ok()?;
    Some(file)
}

/// Shows a note, in place of an earlier one with the same `tag`; a click on it calls `clicked`.
#[cfg(windows)]
pub(crate) fn tell(
    app: &AppHandle,
    tag: &str,
    title: &str,
    line: &str,
    picture: Option<PathBuf>,
    clicked: impl Fn() + Send + 'static,
) {
    // The installer gives the app's shortcut this identity; without an install there is none,
    // and Windows shows nothing. A note that cannot be shown is no reason to disturb.
    let _gone = toast::show(&app.config().identifier, tag, title, line, picture, clicked);
}

#[cfg(not(windows))]
pub(crate) fn tell(
    _app: &AppHandle,
    _tag: &str,
    _title: &str,
    _line: &str,
    _picture: Option<PathBuf>,
    _clicked: impl Fn() + Send + 'static,
) {
}

#[cfg(windows)]
mod toast {
    use std::path::PathBuf;

    use windows::Data::Xml::Dom::{XmlDocument, XmlElement};
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{
        NotificationSetting, ToastNotification, ToastNotificationManager,
    };
    use windows::core::{HSTRING, Interface as _, Result, h};

    /// Whether the person or their administrator turned the app's notes off.
    pub(super) fn blocked(app_id: &str) -> Result<bool> {
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?;
        Ok(notifier.Setting()? != NotificationSetting::Enabled)
    }

    /// Shows a silent note; there is music on. The texts and the picture are put in through the
    /// document, never into its markup.
    pub(super) fn show(
        app_id: &str,
        tag: &str,
        title: &str,
        line: &str,
        cover: Option<PathBuf>,
        clicked: impl Fn() + Send + 'static,
    ) -> Result<()> {
        let document = XmlDocument::new()?;
        document.LoadXml(h!(
            r#"<toast><visual><binding template="ToastGeneric"><text/><text/><image placement="appLogoOverride"/></binding></visual><audio silent="true"/></toast>"#
        ))?;
        let texts = document.GetElementsByTagName(h!("text"))?;
        texts.Item(0)?.SetInnerText(&HSTRING::from(title))?;
        texts.Item(1)?.SetInnerText(&HSTRING::from(line))?;
        let image = document.GetElementsByTagName(h!("image"))?.Item(0)?;
        match cover {
            Some(file) => image.cast::<XmlElement>()?.SetAttribute(
                h!("src"),
                &HSTRING::from(format!("file:///{}", file.display())),
            )?,
            None => {
                image.ParentNode()?.RemoveChild(&image)?;
            }
        }
        let toast = ToastNotification::CreateToastNotification(&document)?;
        toast.SetTag(&HSTRING::from(tag))?;
        toast.Activated(&TypedEventHandler::new(move |_, _| {
            clicked();
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?.Show(&toast)
    }
}
