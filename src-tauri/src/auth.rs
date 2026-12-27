//! Signing in to Google in a window of its own, and signing out.
//!
//! The session lives in the `WebView2` profile that every window of the app shares, where
//! `WebView2` keeps the cookies encrypted for the Windows user. The app reads them when it
//! needs them and stores no copy of its own.
//!
//! Everything here must run from an async command: on Windows, reading cookies or creating a
//! window from a synchronous one deadlocks.

use std::time::Duration;

use rw_domain::sign_in;
use rw_innertube::Credentials;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::{MAIN_WINDOW, account, diary, lang};

/// Label of the sign-in window. No capability names it, so its pages cannot call the app.
const SIGN_IN_WINDOW: &str = "sign-in";

/// Google moves between sign-in steps without loading a new page, so the window is polled.
const POLL: Duration = Duration::from_millis(500);

/// How many polls sign-out waits for `WebView2` to drop the cookies.
const SIGN_OUT_POLLS: u8 = 20;

/// How a sign-in ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SignIn {
    /// The session cookie arrived.
    Done,
    /// The person closed the window.
    Cancelled,
    /// Google refused to sign in from this window.
    Rejected,
    /// A sign-in window was already open; it was brought to the front.
    AlreadyOpen,
}

/// Opens the sign-in window and waits until the person signs in, gives up or is refused.
pub(crate) async fn sign_in(app: &AppHandle) -> tauri::Result<SignIn> {
    if let Some(window) = app.get_webview_window(SIGN_IN_WINDOW) {
        window.set_focus()?;
        return Ok(SignIn::AlreadyOpen);
    }

    let window = WebviewWindowBuilder::new(
        app,
        SIGN_IN_WINDOW,
        WebviewUrl::External(url(sign_in::SIGN_IN_URL)?),
    )
    .title(lang::current(app).pick("Вхід у Google", "Google sign-in"))
    .inner_size(520.0, 720.0)
    .center()
    .additional_browser_args(crate::window::BROWSER_ARGS)
    .on_navigation(sign_in::is_allowed_navigation)
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .build()?;

    let outcome = watch(app, &window).await;
    if app.get_webview_window(SIGN_IN_WINDOW).is_some() {
        window.close()?;
    }
    if matches!(outcome, SignIn::Cancelled | SignIn::Rejected) {
        discard_half_sign_in(app)?;
    }
    Ok(outcome)
}

/// Removes what a sign-in that was given up left behind, such as a Google account that was
/// named but never let in. Cookies only: the rest of the profile is the app's own.
fn discard_half_sign_in(app: &AppHandle) -> tauri::Result<()> {
    let window = main_window(app)?;
    if has_session(&window)? {
        return Ok(());
    }
    for cookie in window.cookies()? {
        window.delete_cookie(cookie)?;
    }
    Ok(())
}

async fn watch(app: &AppHandle, window: &WebviewWindow) -> SignIn {
    loop {
        tokio::time::sleep(POLL).await;
        if app.get_webview_window(SIGN_IN_WINDOW).is_none() {
            return SignIn::Cancelled;
        }
        // Reading fails while the window is closing; the next turn sees that it is gone.
        let Ok(url) = window.url() else { continue };
        if sign_in::is_rejection(&url) {
            return SignIn::Rejected;
        }
        if sign_in::is_music_site(&url) && matches!(has_session(window), Ok(true)) {
            return SignIn::Done;
        }
    }
}

/// Whether the shared profile holds a signed-in session.
pub(crate) fn is_signed_in(app: &AppHandle) -> tauri::Result<bool> {
    has_session(&main_window(app)?)
}

/// The signed-in session for requests, acting as the chosen channel, or `None` for a guest.
pub(crate) fn credentials(app: &AppHandle) -> tauri::Result<Option<Credentials>> {
    Ok(session(app)?.map(|session| session.acting_as(account::page_id(app))))
}

/// The signed-in session as the personal profile, or `None` for a guest.
pub(crate) fn session(app: &AppHandle) -> tauri::Result<Option<Credentials>> {
    let cookies = main_window(app)?
        .cookies_for_url(url(sign_in::MUSIC_URL)?)
        .inspect_err(|error| diary::note(format_args!("cookies: {error}")))?;
    Ok(Credentials::from_cookies(
        cookies.iter().map(|cookie| (cookie.name(), cookie.value())),
    ))
}

/// Removes the session by clearing the shared profile, then reports whether it is gone.
pub(crate) async fn sign_out(app: &AppHandle) -> tauri::Result<bool> {
    let window = main_window(app)?;
    window.clear_all_browsing_data()?;
    for _ in 0..SIGN_OUT_POLLS {
        if !has_session(&window)? {
            return Ok(true);
        }
        tokio::time::sleep(POLL).await;
    }
    Ok(false)
}

fn url(text: &str) -> tauri::Result<Url> {
    text.parse().map_err(tauri::Error::InvalidUrl)
}

fn main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    app.get_webview_window(MAIN_WINDOW)
        .ok_or(tauri::Error::WebviewNotFound)
}

fn has_session(window: &WebviewWindow) -> tauri::Result<bool> {
    let cookies = window.cookies_for_url(url(sign_in::MUSIC_URL)?)?;
    Ok(cookies
        .iter()
        .any(|cookie| cookie.name() == sign_in::SESSION_COOKIE && !cookie.value().is_empty()))
}
