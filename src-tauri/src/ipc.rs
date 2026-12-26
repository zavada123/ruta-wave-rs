//! Everything the interface can ask of the app.
//!
//! The TypeScript side of these types is generated into `src/bindings.ts` by the test below.

use serde::Serialize;
use specta::Type;
use tauri_specta::{Builder, collect_commands};

/// What the interface shows about the running app.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppInfo {
    /// Product name.
    name: String,
    /// Version of the running build.
    version: String,
}

/// Returns the name and version of the running build.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands a command owned arguments"
)]
fn app_info(app: tauri::AppHandle) -> AppInfo {
    let package = app.package_info();
    AppInfo {
        name: package.name.clone(),
        version: package.version.to_string(),
    }
}

/// The single list of commands, shared by the app and the binding generator.
pub(crate) fn builder() -> Builder<tauri::Wry> {
    Builder::new().commands(collect_commands![app_info])
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use specta_typescript::Typescript;

    use super::*;

    /// Tauri Specta always appends helpers for Tauri's built-in events, and those helpers
    /// use `any` and type assertions. The app only calls commands, so they are cut out.
    fn commands_only(generated: &str) -> Option<String> {
        let (head, rest) = generated.split_once("\n/** Built-in Tauri events */")?;
        let (_events, rest) = rest.split_once("\n/* Types */")?;
        let (types, _runtime) = rest.split_once("\n/* Tauri Specta runtime */")?;
        let head = head.replace(
            "import * as __TAURI_EVENT from \"@tauri-apps/api/event\";\n",
            "",
        );
        Some(format!(
            "{}\n\n/* Types */{}\n",
            head.trim_end(),
            types.trim_end()
        ))
    }

    /// Rewrites the bindings. CI then fails if the committed file was out of date.
    #[test]
    fn export_bindings() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/bindings.ts");
        builder()
            .export(Typescript::default(), &path)
            .expect("the bindings can be written");

        let generated = fs::read_to_string(&path).expect("the bindings can be read back");
        let bindings = commands_only(&generated).expect("the generator's layout is unchanged");
        fs::write(&path, bindings).expect("the bindings can be rewritten");
    }
}
