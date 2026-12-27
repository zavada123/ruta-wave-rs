//! Links that ask the app to open something: `rutawave://` links, the music site's own
//! addresses, and Internet shortcuts that hold one of them.

use std::fs::File;
use std::io::Read as _;
use std::path::Path;
use std::sync::{Mutex, PoisonError};

use rw_domain::MusicLink;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

/// A shortcut file is a few lines; no more of a file than this is read.
const MAX_SHORTCUT: u64 = 64 * 1024;

#[derive(Default)]
struct Inbox {
    listener: Option<Channel<MusicLink>>,
    /// A link that came before the interface was ready for it.
    waiting: Option<MusicLink>,
}

#[derive(Default)]
pub(crate) struct Links(Mutex<Inbox>);

/// What the arguments of a start, made in `folder`, ask for. A protocol handler and a
/// dropped file each give one argument; where there are more, something was smuggled in.
pub(crate) fn asked(arguments: &[String], folder: &Path) -> Option<MusicLink> {
    let [_program, argument] = arguments else {
        return None;
    };
    MusicLink::parse(argument).or_else(|| shortcut(&folder.join(argument)))
}

fn shortcut(path: &Path) -> Option<MusicLink> {
    if !path.extension()?.eq_ignore_ascii_case("url") {
        return None;
    }
    let file = File::open(path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_SHORTCUT).read_to_end(&mut bytes).ok()?;
    MusicLink::from_shortcut(&String::from_utf8_lossy(&bytes))
}

/// Shows the app and passes the link to the interface.
pub(crate) fn open(app: &AppHandle, link: MusicLink) {
    if let MusicLink::Browser { url } = &link {
        // With no browser to open there is nothing else to do.
        let _opened = tauri_plugin_opener::open_url(url, None::<&str>);
        return;
    }
    crate::show_main(app);
    let links = app.state::<Links>();
    let mut inbox = links.0.lock().unwrap_or_else(PoisonError::into_inner);
    let sent = inbox
        .listener
        .as_ref()
        .is_some_and(|listener| listener.send(link.clone()).is_ok());
    if !sent {
        inbox.waiting = Some(link);
    }
}

/// Sends the links that ask the app to open something, now and as they come.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands a command its arguments by value"
)]
pub(crate) fn links_subscribe(app: AppHandle, links: Channel<MusicLink>) {
    let state = app.state::<Links>();
    let mut inbox = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(link) = inbox.waiting.take()
        && links.send(link.clone()).is_err()
    {
        inbox.waiting = Some(link);
    }
    inbox.listener = Some(links);
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::asked;

    fn arguments(given: &[&str]) -> Vec<String> {
        given.iter().map(|&text| text.to_owned()).collect()
    }

    #[test]
    fn takes_one_link_and_nothing_smuggled_with_it() {
        let folder = Path::new(".");
        let link = "rutawave://explore";
        assert!(asked(&arguments(&["app", link]), folder).is_some());
        assert_eq!(asked(&arguments(&["app"]), folder), None);
        assert_eq!(asked(&arguments(&["app", link, "--flag"]), folder), None);
    }

    #[test]
    fn follows_an_internet_shortcut() {
        let folder = std::env::temp_dir();
        let name = format!("rutawave-test-{}.URL", std::process::id());
        std::fs::write(
            folder.join(&name),
            "[InternetShortcut]\r\nURL=rutawave://charts\r\n",
        )
        .expect("a shortcut in the temporary folder");
        let found = asked(&arguments(&["app", &name]), &folder);
        std::fs::remove_file(folder.join(&name)).expect("the shortcut to be removed");
        assert!(found.is_some());
        assert_eq!(asked(&arguments(&["app", "missing.url"]), &folder), None);
    }
}
