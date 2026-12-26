//! Everything the interface can ask of the app.
//!
//! The TypeScript side of these types is generated into `src/bindings.ts` by the test below.

use serde::Serialize;
use specta::Type;
use tauri_specta::{Builder, collect_commands};

use crate::auth;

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

/// Whether someone is signed in.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Session {
    /// A session is stored.
    SignedIn,
    /// No session is stored.
    SignedOut,
    /// The app could not find out, or could not sign out.
    Failed {
        /// What went wrong, without any cookie value.
        message: String,
    },
}

/// How a sign-in ended.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum SignInReply {
    /// Signed in.
    SignedIn,
    /// The window was closed before the sign-in finished.
    Cancelled,
    /// Google refused to sign in from the app's window.
    Rejected,
    /// A sign-in window is already open.
    AlreadyOpen,
    /// The window could not be opened.
    Failed {
        /// What went wrong.
        message: String,
    },
}

/// Reports whether someone is signed in.
#[tauri::command]
async fn session_status(app: tauri::AppHandle) -> Session {
    match auth::is_signed_in(&app) {
        Ok(true) => Session::SignedIn,
        Ok(false) => Session::SignedOut,
        Err(error) => Session::Failed {
            message: error.to_string(),
        },
    }
}

/// Opens the Google sign-in window and answers when it is over.
#[tauri::command]
async fn sign_in(app: tauri::AppHandle) -> SignInReply {
    match auth::sign_in(&app).await {
        Ok(auth::SignIn::Done) => SignInReply::SignedIn,
        Ok(auth::SignIn::Cancelled) => SignInReply::Cancelled,
        Ok(auth::SignIn::Rejected) => SignInReply::Rejected,
        Ok(auth::SignIn::AlreadyOpen) => SignInReply::AlreadyOpen,
        Err(error) => SignInReply::Failed {
            message: error.to_string(),
        },
    }
}

/// Signs out and reports the session that is left.
#[tauri::command]
async fn sign_out(app: tauri::AppHandle) -> Session {
    match auth::sign_out(&app).await {
        Ok(true) => Session::SignedOut,
        Ok(false) => Session::Failed {
            message: "WebView2 did not remove the session".to_owned(),
        },
        Err(error) => Session::Failed {
            message: error.to_string(),
        },
    }
}

/// The single list of commands, shared by the app and the binding generator.
pub(crate) fn builder() -> Builder<tauri::Wry> {
    Builder::new().commands(collect_commands![
        app_info,
        session_status,
        sign_in,
        sign_out
    ])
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
