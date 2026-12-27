//! Noticing calls: another app recording from the microphone.
//!
//! Windows notes, for its privacy page, when each app last began and stopped using the
//! microphone; one that has begun and not stopped is recording now. Only that note is read.
//! The app never opens the microphone.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use specta::Type;
use tauri::AppHandle;

use crate::{player, settings};

/// How often the note is read.
const POLL: Duration = Duration::from_secs(1);
/// Recording has to go on this long to count as a call.
const ENTER: Duration = Duration::from_millis(1500);
/// And silence has to last this long for the call to count as over.
const EXIT: Duration = Duration::from_secs(5);
/// A use that began longer ago than this was left behind by a crash or a shutdown.
const LONGEST: Duration = Duration::from_hours(12);

/// Parts of Windows that record with nobody on a call: the recorder, the level meter of the
/// sound settings, voice typing and the old assistant.
const BUILT_IN: [&str; 4] = [
    "Microsoft.WindowsSoundRecorder_8wekyb3d8bbwe",
    "windows.immersivecontrolpanel_cw5n1h2txyewy",
    "MicrosoftWindows.Client.CBS_cw5n1h2txyewy",
    "Microsoft.549981C3F5F10_8wekyb3d8bbwe",
];
/// The app's own program, which records nothing but must never count.
const OWN: &str = "rutawave.exe";

/// What Windows noted of one app. The times are in its own units since its own epoch.
#[derive(Debug, Clone)]
struct Use {
    /// The family name of a packaged app, or the file name of a program.
    app: String,
    /// When it last began to record; zero if never.
    started: u64,
    /// When it stopped; zero while it goes on.
    stopped: u64,
}

/// An app that has used the microphone, to leave out of what counts as a call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub(crate) struct CallApp {
    /// What the settings keep.
    id: String,
    /// What to call it.
    name: String,
}

fn among<'a>(app: &str, apps: impl IntoIterator<Item = &'a str>) -> bool {
    apps.into_iter()
        .any(|other| other.eq_ignore_ascii_case(app))
}

fn can_be_a_call(app: &str) -> bool {
    !among(app, BUILT_IN) && !app.eq_ignore_ascii_case(OWN)
}

/// Whether an app that counts is recording at `now`.
fn recording(uses: &[Use], exceptions: &[String], now: u64) -> bool {
    let longest = ticks(LONGEST);
    uses.iter().any(|one| {
        one.stopped == 0
            && one.started != 0
            && now.saturating_sub(one.started) < longest
            && can_be_a_call(&one.app)
            && !among(&one.app, exceptions.iter().map(String::as_str))
    })
}

/// A span of time in the units Windows counts it in, a ten-millionth of a second.
fn ticks(span: Duration) -> u64 {
    u64::try_from(span.as_nanos() / 100).unwrap_or(u64::MAX)
}

/// The time now as Windows counts it, from the start of 1601.
fn now() -> u64 {
    const FROM_1601_TO_1970: Duration = Duration::from_hours(3_234_576);
    let since_1970 = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    ticks(FROM_1601_TO_1970 + since_1970)
}

/// Turns samples into a call that begins and ends only once the new state has held.
#[derive(Debug, Default)]
struct Debounce {
    on_call: bool,
    since: Option<Instant>,
}

impl Debounce {
    /// The new state, when this sample makes it change.
    fn update(&mut self, recording: bool, at: Instant) -> Option<bool> {
        if recording == self.on_call {
            self.since = None;
            return None;
        }
        let since = *self.since.get_or_insert(at);
        if at.duration_since(since) < if recording { ENTER } else { EXIT } {
            return None;
        }
        self.on_call = recording;
        self.since = None;
        Some(recording)
    }
}

/// Watches for calls as long as the app runs, and tells the player when one begins and ends.
pub(crate) fn watch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut debounce = Debounce::default();
        let mut tick = tokio::time::interval(POLL);
        loop {
            tick.tick().await;
            let settings = settings::current(&app);
            if !settings.pause_during_calls {
                // Turned off is not the same as a call that ended: nothing starts to play.
                debounce = Debounce::default();
                continue;
            }
            // A note that cannot be read ends no call.
            let Some(uses) = uses() else {
                continue;
            };
            let sample = recording(&uses, &settings.call_exceptions, now());
            if let Some(on_call) = debounce.update(sample, Instant::now()) {
                player::call_changed(&app, on_call, settings.resume_after_call);
            }
        }
    });
}

/// The apps that have ever used the microphone, by name.
#[tauri::command]
pub(crate) async fn call_apps() -> Vec<CallApp> {
    apps_of(uses().unwrap_or_default())
}

fn apps_of(uses: Vec<Use>) -> Vec<CallApp> {
    let mut apps: Vec<CallApp> = uses
        .into_iter()
        .filter(|one| can_be_a_call(&one.app))
        .map(|one| CallApp {
            name: name_of(&one.app),
            id: one.app,
        })
        .collect();
    apps.sort_by_key(|app| (app.name.to_lowercase(), app.id.to_lowercase()));
    apps.dedup_by(|a, b| a.id.eq_ignore_ascii_case(&b.id));
    apps
}

/// "Discord" of `Discord.exe`, "Teams" of `Microsoft.Teams_8wekyb3d8bbwe`.
fn name_of(app: &str) -> String {
    let program = app
        .len()
        .checked_sub(4)
        .and_then(|end| app.split_at_checked(end))
        .filter(|(_, extension)| extension.eq_ignore_ascii_case(".exe"));
    if let Some((name, _)) = program {
        return name.to_owned();
    }
    let family = app.split_once('_').map_or(app, |(family, _)| family);
    family
        .rsplit_once('.')
        .map_or(family, |(_, last)| last)
        .to_owned()
}

/// Windows' note for every app, or `None` when it cannot be read.
#[cfg(windows)]
fn uses() -> Option<Vec<Use>> {
    use windows_registry::{CURRENT_USER, Key};

    const STORE: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";

    fn read(apps: &Key, key: &str, app: &str) -> Option<Use> {
        let noted = apps.open(key).ok()?;
        Some(Use {
            app: app.to_owned(),
            started: noted.get_u64("LastUsedTimeStart").ok()?,
            stopped: noted.get_u64("LastUsedTimeStop").ok()?,
        })
    }

    let store = CURRENT_USER.open(STORE).ok()?;
    let mut uses = Vec::new();
    for name in store.keys().ok()? {
        if name == "NonPackaged" {
            let programs = store.open(&name).ok()?;
            for path in programs.keys().ok()? {
                // The path of the program, with `#` for every `\`.
                let file = path.rsplit('#').next().unwrap_or(&path);
                uses.extend(read(&programs, &path, file));
            }
        } else {
            uses.extend(read(&store, &name, &name));
        }
    }
    Some(uses)
}

#[cfg(not(windows))]
fn uses() -> Option<Vec<Use>> {
    None
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::{Debounce, LONGEST, Use, apps_of, name_of, recording, ticks};

    const NOW: u64 = 1_000_000_000_000_000;

    fn using(app: &str, ago: Duration, stopped: u64) -> Use {
        Use {
            app: app.to_owned(),
            started: NOW - ticks(ago),
            stopped,
        }
    }

    #[test]
    fn a_call_is_another_app_recording_now() {
        let minute = Duration::from_secs(60);
        let talking = [using("Discord.exe", minute, 0)];
        assert!(recording(&talking, &[], NOW));
        assert!(!recording(&talking, &["discord.exe".to_owned()], NOW));
        // Done, left behind long ago, never begun, a part of Windows, or the app itself.
        let quiet = [
            using("Discord.exe", minute, NOW),
            using("zoom.exe", LONGEST + minute, 0),
            Use {
                app: "new.exe".to_owned(),
                started: 0,
                stopped: 0,
            },
            using("Microsoft.WindowsSoundRecorder_8wekyb3d8bbwe", minute, 0),
            using("RutaWave.exe", minute, 0),
        ];
        assert!(!recording(&quiet, &[], NOW));
    }

    #[test]
    fn a_call_begins_and_ends_only_when_it_holds() {
        let start = Instant::now();
        let at = |seconds: f64| start + Duration::from_secs_f64(seconds);
        let mut debounce = Debounce::default();
        assert_eq!(debounce.update(true, at(0.0)), None);
        assert_eq!(debounce.update(true, at(1.0)), None);
        // A break starts the count again.
        assert_eq!(debounce.update(false, at(1.2)), None);
        assert_eq!(debounce.update(true, at(2.0)), None);
        assert_eq!(debounce.update(true, at(3.5)), Some(true));
        assert_eq!(debounce.update(false, at(4.0)), None);
        assert_eq!(debounce.update(false, at(8.9)), None);
        assert_eq!(debounce.update(false, at(9.0)), Some(false));
    }

    #[test]
    fn apps_are_listed_once_under_a_short_name() {
        assert_eq!(name_of("Discord.EXE"), "Discord");
        assert_eq!(name_of("Microsoft.Teams_8wekyb3d8bbwe"), "Teams");
        assert_eq!(name_of("MSTeams_8wekyb3d8bbwe"), "MSTeams");
        assert_eq!(name_of("ап"), "ап");
        let apps = apps_of(vec![
            using("zoom.exe", Duration::ZERO, 0),
            using("Discord.exe", Duration::ZERO, 0),
            using("discord.exe", Duration::ZERO, 0),
        ]);
        let names: Vec<&str> = apps.iter().map(|app| app.name.as_str()).collect();
        assert_eq!(names, ["Discord", "zoom"]);
    }
}
