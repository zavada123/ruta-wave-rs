//! The small file in which playback keeps its choices and its last track between launches.

use std::fs;
use std::io::{self, Read};

use rw_player::Kept;
use tauri::{AppHandle, Manager};

const FILE: &str = "playback.json";
/// The file holds a few hundred bytes; anything much larger is not what was written.
const MAX_BYTES: u64 = 16 * 1024;

/// What was kept, or nothing when there is no file or it cannot be read.
pub(crate) fn read(app: &AppHandle) -> Kept {
    let mut text = String::new();
    let read = app
        .path()
        .app_data_dir()
        .map_err(io::Error::other)
        .and_then(|folder| fs::File::open(folder.join(FILE)))
        .and_then(|file| file.take(MAX_BYTES).read_to_string(&mut text));
    match read {
        Ok(_) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => Kept::default(),
    }
}

/// Replaces the file whole, so that a crash in the middle leaves the old one.
pub(crate) fn write(app: &AppHandle, kept: &Kept) -> io::Result<()> {
    let folder = app.path().app_data_dir().map_err(io::Error::other)?;
    fs::create_dir_all(&folder)?;
    let draft = folder.join("playback.tmp");
    fs::write(&draft, serde_json::to_vec(kept)?)?;
    fs::rename(draft, folder.join(FILE))
}
