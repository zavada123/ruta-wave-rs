//! Quitting waits, briefly, for what the page has not sent yet: a removal holds back until
//! its message closes, so that it can be taken back.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

/// A page that does not answer within this does not keep the app from ending.
const WAIT: Duration = Duration::from_secs(2);

#[derive(Default)]
pub(crate) struct Closing {
    page: Mutex<Option<Channel<()>>>,
    asked: AtomicBool,
}

/// The page says how to tell it that the app is quitting.
#[tauri::command]
pub(crate) async fn closing_subscribe(
    closing: Channel<()>,
    state: State<'_, Closing>,
) -> Result<(), ()> {
    *state.page.lock().unwrap_or_else(PoisonError::into_inner) = Some(closing);
    Ok(())
}

/// Nothing more waits to be sent; the app, asked to quit, can go.
#[tauri::command]
pub(crate) async fn closing_done(app: AppHandle) {
    if app.state::<Closing>().asked.load(Ordering::Relaxed) {
        app.exit(0);
    }
}

/// Ends the app, once the page has sent what waits or has had two seconds for it.
pub(crate) fn exit(app: &AppHandle) {
    let closing = app.state::<Closing>();
    let told = !closing.asked.swap(true, Ordering::Relaxed)
        && closing
            .page
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .as_ref()
            .is_some_and(|page| page.send(()).is_ok());
    // Without a page to ask, or asked a second time, there is nothing to wait for.
    if !told {
        app.exit(0);
        return;
    }
    for window in app.webview_windows().values() {
        // It is closing anyway.
        let _gone = window.hide();
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(WAIT).await;
        app.exit(0);
    });
}
