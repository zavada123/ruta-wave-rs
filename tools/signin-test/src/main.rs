//! A one-window test: does Google allow signing in to `YouTube` Music inside `WebView2` on this PC?
//!
//! The session is not kept: the webview runs in `InPrivate` mode, and the report holds no cookie values.

#![windows_subsystem = "windows"]

#[cfg(windows)]
mod app;

#[cfg(windows)]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    app::run()
}

#[cfg(not(windows))]
fn main() {
    eprintln!("This test only runs on Windows.");
}
