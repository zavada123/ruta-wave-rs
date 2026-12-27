//! Whether a newer release of the app has been published. Nothing is downloaded or installed:
//! the person is told, and shown the page to get it from.

use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rw_domain::release::{self, Release};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager};

use crate::lang::{self, Language};
use crate::{memory, notify, settings};

const LIST: &str = "https://api.github.com/repos/zavada123/ruta-wave-rs/releases?per_page=30";
const FILE: &str = "updates.json";
/// The start of the app is left to itself.
const FIRST_LOOK: Duration = Duration::from_secs(10);
/// How often it is asked whether a look is due.
const HOUR: Duration = Duration::from_hours(1);
/// Seconds between two looks the app takes by itself.
const DAY: u32 = 24 * 60 * 60;
const TIMEOUT: Duration = Duration::from_secs(20);
/// Far more than thirty releases take.
const MOST: usize = 2 * 1024 * 1024;

/// What was learned, kept for the next start.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Kept {
    /// Seconds since 1970.
    checked_at: Option<u32>,
    newer: Option<Release>,
    /// The version a note was last shown for.
    told: Option<String>,
}

/// Held over reading and writing what is kept.
#[derive(Default)]
pub(crate) struct Updates(Mutex<()>);

/// What the settings window shows of updates.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UpdateInfo {
    /// The version in use.
    version: String,
    /// When releases were last looked at, in seconds since 1970.
    checked_at: Option<u32>,
    /// The release to move to.
    newer: Option<Release>,
}

/// What is known without asking anyone.
#[tauri::command]
pub(crate) async fn update_info(app: AppHandle) -> UpdateInfo {
    info(&app)
}

/// Looks at the releases now; `None` when they cannot be read.
#[tauri::command]
pub(crate) async fn check_updates(app: AppHandle, betas: bool) -> Option<UpdateInfo> {
    look(&app, betas).await
}

/// Opens the page of the newer release in the browser.
#[tauri::command]
pub(crate) async fn open_update(app: AppHandle) {
    if let Some(newer) = info(&app).newer {
        // With no browser to open there is nothing else to do.
        let _opened = tauri_plugin_opener::open_url(newer.page, None::<&str>);
    }
}

/// Looks once a day, while the person wants that, and tells of a new release.
pub(crate) fn watch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_LOOK).await;
        loop {
            let chosen = settings::current(&app);
            if chosen.check_updates
                && due(info(&app).checked_at)
                && look(&app, chosen.beta_updates).await.is_some()
            {
                announce(&app);
            }
            tokio::time::sleep(HOUR).await;
        }
    });
}

fn now() -> Option<u32> {
    let since = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
    u32::try_from(since.as_secs()).ok()
}

fn due(checked_at: Option<u32>) -> bool {
    checked_at
        .zip(now())
        .is_none_or(|(checked, now)| now.saturating_sub(checked) >= DAY)
}

/// The version with the number of the build that made it, when the builder gave one.
fn shown(version: String, build: Option<&str>) -> String {
    match build {
        Some(build) if !build.is_empty() => format!("{version} ({build})"),
        _ => version,
    }
}

fn info(app: &AppHandle) -> UpdateInfo {
    let current = &app.package_info().version;
    let kept: Kept = memory::read(app, FILE);
    UpdateInfo {
        version: shown(current.to_string(), option_env!("RUTAWAVE_BUILD")),
        checked_at: kept.checked_at,
        newer: kept.newer.filter(|release| release.is_after(current)),
    }
}

fn note<T>(app: &AppHandle, change: impl FnOnce(&mut Kept) -> T) -> T {
    let updates = app.state::<Updates>();
    let _held = updates.0.lock().unwrap_or_else(PoisonError::into_inner);
    let mut kept: Kept = memory::read(app, FILE);
    let answer = change(&mut kept);
    // What is not written is learned again at the next look.
    let _gone = memory::write(app, FILE, &kept);
    answer
}

async fn look(app: &AppHandle, betas: bool) -> Option<UpdateInfo> {
    let answer = listed().await.ok()?;
    let newer = release::newest_after(&answer, &app.package_info().version, betas).ok()?;
    note(app, |kept| {
        kept.checked_at = now();
        kept.newer = newer;
    });
    Some(info(app))
}

async fn listed() -> Result<Vec<u8>, reqwest::Error> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .timeout(TIMEOUT)
        .user_agent("RutaWave")
        .build()?;
    let mut answer = client
        .get(LIST)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await?
        .error_for_status()?;
    let mut bytes = Vec::new();
    // What is cut short does not read as a list, and counts as no answer.
    while bytes.len() <= MOST
        && let Some(chunk) = answer.chunk().await?
    {
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

/// Shows a note of the newer release, once for each, while the app is not in front.
fn announce(app: &AppHandle) {
    if !settings::current(app).notify_updates || notify::in_front(app) {
        return;
    }
    let Some(newer) = info(app).newer else {
        return;
    };
    let first = note(app, |kept| {
        kept.told.replace(newer.version.clone()).as_ref() != Some(&newer.version)
    });
    if !first {
        return;
    }
    let language = lang::current(app);
    let version = newer.version;
    let title = match language {
        Language::Uk => format!("Доступна RutaWave {version}"),
        Language::En => format!("RutaWave {version} is available"),
    };
    let line = language.pick(
        "Натисніть, щоб побачити подробиці.",
        "Click to see the details.",
    );
    let clicked = app.clone();
    notify::tell(app, "update", &title, line, None, move || {
        settings::show_updates(&clicked);
    });
}

#[cfg(test)]
mod tests {
    use super::shown;

    #[test]
    fn the_build_follows_the_version() {
        assert_eq!(shown("0.1.0".to_owned(), Some("42")), "0.1.0 (42)");
        assert_eq!(shown("0.1.0".to_owned(), Some("")), "0.1.0");
        assert_eq!(shown("0.1.0".to_owned(), None), "0.1.0");
    }
}
