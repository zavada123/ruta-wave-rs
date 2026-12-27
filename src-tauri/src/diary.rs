//! A short record of what went wrong, so that the why can be found afterwards. It takes only
//! kinds of failure: never a name, an address, a search or anything of the session.

use std::fmt;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

const FILE: &str = "rutawave.log";
/// Past this the record starts anew, and the one before it is kept.
const MAX_BYTES: u64 = 64 * 1024;

static PATH: OnceLock<PathBuf> = OnceLock::new();

/// Says where the record is kept. Until then, and where there is no data folder, nothing is.
pub(crate) fn open(app: &AppHandle) {
    if let Ok(folder) = app.path().app_data_dir() {
        let _set = PATH.set(folder.join(FILE));
    }
}

/// Adds a line, with the time in seconds since 1970.
pub(crate) fn note(what: impl fmt::Display) {
    if let Some(path) = PATH.get() {
        let seconds = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |passed| passed.as_secs());
        // A record that cannot be written is not worth failing anything over.
        let _lost = add(path, &format!("{seconds} {what}\n"));
    }
}

fn add(path: &Path, line: &str) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    if fs::metadata(path).is_ok_and(|file| file.len() >= MAX_BYTES) {
        fs::rename(path, path.with_extension("old.log"))?;
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(line.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_record_is_put_aside_and_a_new_one_begun() {
        let folder = std::env::temp_dir().join(format!("rutawave-diary-{}", std::process::id()));
        let path = folder.join(FILE);
        let long = "x".repeat(usize::try_from(MAX_BYTES).expect("fits"));
        add(&path, &long).expect("the folder can be written to");
        add(&path, "1 next\n").expect("the folder can be written to");
        assert_eq!(fs::read_to_string(&path).expect("there"), "1 next\n");
        assert_eq!(
            fs::read_to_string(folder.join("rutawave.old.log")).expect("kept"),
            long
        );
        let _left = fs::remove_dir_all(folder);
    }
}
