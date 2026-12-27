//! Small files in the app's data folder that hold what is kept between launches. Signing out
//! leaves them alone, unlike what the interface itself stores.

use std::fs;
use std::io::{self, Read};

use serde::Serialize;
use serde::de::DeserializeOwned;
use tauri::{AppHandle, Manager};

/// The files hold a few hundred bytes; anything much larger is not what was written.
const MAX_BYTES: u64 = 16 * 1024;

/// What was kept in `file`, or the default when there is none or it cannot be read.
pub(crate) fn read<T: DeserializeOwned + Default>(app: &AppHandle, file: &str) -> T {
    let mut text = String::new();
    let read = app
        .path()
        .app_data_dir()
        .map_err(io::Error::other)
        .and_then(|folder| fs::File::open(folder.join(file)))
        .and_then(|found| found.take(MAX_BYTES).read_to_string(&mut text));
    match read {
        Ok(_) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => T::default(),
    }
}

/// Replaces the file whole, so that a crash in the middle leaves the old one.
pub(crate) fn write<T: Serialize>(app: &AppHandle, file: &str, kept: &T) -> io::Result<()> {
    let folder = app.path().app_data_dir().map_err(io::Error::other)?;
    fs::create_dir_all(&folder)?;
    let draft = folder.join(format!("{file}.new"));
    fs::write(&draft, serde_json::to_vec(kept)?)?;
    fs::rename(draft, folder.join(file))
}
