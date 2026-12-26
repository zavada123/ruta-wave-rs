//! The `RutaWave` desktop app: the Tauri shell and the commands the interface may call.

mod ipc;

/// Builds the app and runs it until its last window closes.
///
/// # Errors
///
/// Returns Tauri's error when the app cannot start, for example without a web view runtime.
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .invoke_handler(ipc::builder().invoke_handler())
        .run(tauri::generate_context!())
}
