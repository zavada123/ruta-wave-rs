//! The language of the app. It is settled once, at the start; a change of the setting takes
//! effect at the next one.

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager};

/// Sets the language whatever the setting says, for the test of the built app, which reads
/// its Ukrainian on a machine that speaks English.
const OVERRIDE: &str = "RUTAWAVE_LANGUAGE";

/// What the settings ask for.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum LanguageChoice {
    /// The language of Windows, where the app speaks it, and English where it does not.
    #[default]
    System,
    Uk,
    En,
}

/// A language the app speaks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Language {
    Uk,
    En,
}

impl Language {
    /// The language for `choice` where Windows is set to the locale `system`.
    fn of(choice: LanguageChoice, system: Option<&str>) -> Self {
        match choice {
            LanguageChoice::Uk => Self::Uk,
            LanguageChoice::En => Self::En,
            LanguageChoice::System => {
                let spoken = system.and_then(|locale| locale.split(['-', '_', '.']).next());
                if spoken.is_some_and(|spoken| spoken.eq_ignore_ascii_case("uk")) {
                    Self::Uk
                } else {
                    Self::En
                }
            }
        }
    }

    /// Its two letters.
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::Uk => "uk",
            Self::En => "en",
        }
    }

    /// The wording that is in this language.
    pub(crate) fn pick(self, ukrainian: &'static str, english: &'static str) -> &'static str {
        match self {
            Self::Uk => ukrainian,
            Self::En => english,
        }
    }

    /// Tells a page of the app which language to speak, before any script of its own runs.
    pub(crate) fn script(self) -> String {
        format!(
            "Object.defineProperty(window, '__rwLanguage', {{ value: '{}' }});",
            self.code()
        )
    }
}

/// The language a start with `choice` speaks.
pub(crate) fn resolve(choice: LanguageChoice) -> Language {
    let choice = match std::env::var(OVERRIDE).as_deref() {
        Ok("uk") => LanguageChoice::Uk,
        Ok("en") => LanguageChoice::En,
        _ => choice,
    };
    Language::of(choice, sys_locale::get_locale().as_deref())
}

/// The language of this run.
pub(crate) fn current(app: &AppHandle) -> Language {
    *app.state::<Language>()
}

/// Whether the app would speak another language at its next start with `choice`.
#[tauri::command]
pub(crate) async fn language_changes(app: AppHandle, choice: LanguageChoice) -> bool {
    resolve(choice) != current(&app)
}

/// Starts the app anew, to speak the language chosen.
#[tauri::command]
pub(crate) async fn restart_app(app: AppHandle) {
    crate::player::keep(&app);
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::{Language, LanguageChoice};

    #[test]
    fn follows_windows_unless_told() {
        for (system, language) in [
            (Some("uk-UA"), Language::Uk),
            (Some("UK_ua.UTF-8"), Language::Uk),
            (Some("en-US"), Language::En),
            (Some("ru-RU"), Language::En),
            (None, Language::En),
        ] {
            assert_eq!(Language::of(LanguageChoice::System, system), language);
        }
        assert_eq!(
            Language::of(LanguageChoice::Uk, Some("en-US")),
            Language::Uk
        );
        assert_eq!(
            Language::of(LanguageChoice::En, Some("uk-UA")),
            Language::En
        );
    }
}
