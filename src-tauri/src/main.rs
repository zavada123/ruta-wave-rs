//! Entry point of the `RutaWave` executable.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    match rutawave::run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            report(&error);
            ExitCode::FAILURE
        }
    }
}

#[expect(
    clippy::print_stderr,
    reason = "the window never opened, so there is nowhere else to say why"
)]
fn report(error: &tauri::Error) {
    eprintln!("RutaWave could not start: {error}");
}
