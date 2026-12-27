//! Generates the Tauri glue and the permission of every command the app defines.

use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    // A command listed here is refused unless a capability grants it to the window.
    // Keep the list in step with `collect_commands!` in `src/ipc.rs`.
    let manifest = tauri_build::AppManifest::new().commands(&[
        "session_status",
        "sign_in",
        "sign_out",
        "browse",
        "browse_more",
        "entity",
        "list_more",
        "search",
        "search_more",
        "track_details",
        "lyrics",
        "related",
        "suggestions",
        "forget_search",
        "sidebar_playlists",
        "library",
        "library_more",
        "podcasts",
        "podcasts_more",
        "history",
        "remove_from_history",
        "rate",
        "playlist_add",
        "playlist_remove",
        "playlist_create",
        "playlist_delete",
        "playlist_edit",
        "playlist_move",
        "set_saved",
        "set_subscribed",
        "player_subscribe",
        "player_play",
        "player_command",
        "player_enqueue",
        "player_report",
        "settings_subscribe",
        "settings_set",
        "open_settings",
        "call_apps",
        "notifications_blocked",
        "open_notification_settings",
        "account_menu",
        "account_switch",
        "account_info",
        "links_subscribe",
        "artwork_tint",
        "language_changes",
        "restart_app",
        "open_mini_player",
        "close_mini_player",
        "show_main_window",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))?;
    Ok(())
}
