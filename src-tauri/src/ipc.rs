//! Everything the interface can ask of the app.
//!
//! The TypeScript side of these types is generated into `src/bindings.ts` by the test below.

use rw_innertube::Client;
use rw_player::PageMessage;
use serde::Serialize;
use specta::Type;
use tauri::Manager;
use tauri_specta::{Builder, collect_commands};

use crate::{
    MAIN_WINDOW, account, auth, calls, catalog, closing, lang, links, mini, notify, player,
    playlists, settings, theme, updates,
};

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
    let outcome = auth::sign_in(&app).await;
    // The guest identity does not follow into the session, and neither does what it played.
    app.state::<Client>().forget();
    if matches!(outcome, Ok(auth::SignIn::Done)) {
        // Without a window to close there is nothing left playing.
        let _gone = player::reset(&app);
        // The channel chosen before belongs to whoever was signed in then.
        account::forget(&app);
    }
    match outcome {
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
async fn sign_out(window: tauri::WebviewWindow) -> Session {
    let app = window.app_handle().clone();
    // Before the cookies go, so that the page does not play on as nobody in particular.
    let _gone = player::reset(&app);
    account::forget(&app);
    let outcome = auth::sign_out(&app).await;
    app.state::<Client>().forget();
    // Asked from the settings: the app's own window has to start over as a guest.
    if window.label() != MAIN_WINDOW
        && let Some(main) = app.get_webview_window(MAIN_WINDOW)
    {
        // A window that cannot be reached is closing, and needs no telling.
        let _gone = main.eval("location.reload()");
    }
    match outcome {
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
    // One TypeScript type per Rust type: what the app sends and what it takes are the same.
    Builder::new()
        .disable_serde_phases()
        .commands(collect_commands![
            session_status,
            sign_in,
            sign_out,
            catalog::browse,
            catalog::browse_more,
            catalog::entity,
            catalog::list_more,
            catalog::search,
            catalog::search_more,
            catalog::track_details,
            calls::call_apps,
            updates::update_info,
            updates::check_updates,
            updates::open_update,
            closing::closing_subscribe,
            closing::closing_done,
            notify::notifications_blocked,
            notify::open_notification_settings,
            account::account_menu,
            account::account_switch,
            account::account_info,
            account::expiry_subscribe,
            links::links_subscribe,
            theme::artwork_tint,
            lang::language_changes,
            lang::restart_app,
            catalog::lyrics,
            catalog::related,
            catalog::suggestions,
            catalog::forget_search,
            catalog::sidebar_playlists,
            catalog::library,
            catalog::library_more,
            catalog::podcasts,
            catalog::podcasts_more,
            catalog::history,
            catalog::remove_from_history,
            catalog::rate,
            playlists::playlist_add,
            playlists::playlist_remove,
            playlists::playlist_create,
            playlists::playlist_delete,
            playlists::playlist_edit,
            playlists::playlist_move,
            playlists::set_saved,
            playlists::set_subscribed,
            player::player_subscribe,
            player::player_play,
            player::player_command,
            player::player_network,
            player::player_enqueue,
            player::player_report,
            settings::settings_subscribe,
            settings::settings_set,
            settings::open_settings,
            mini::open_mini_player,
            mini::close_mini_player,
            mini::show_main_window
        ])
        // The player page's script shares these with the app.
        .typ::<PageMessage>()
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
