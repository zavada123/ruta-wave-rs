//! Small files in the app's data folder that hold what is kept between launches. Signing out
//! leaves them alone, unlike what the interface itself stores.

use std::fs;
use std::io::{self, Read, Write};
use std::path::Path;

use serde::Serialize;
use serde::de::DeserializeOwned;
use tauri::{AppHandle, Manager};

/// The largest of these files holds the list of what is never played; this is room for tens
/// of thousands of entries, and anything larger is not what was written.
const MAX_BYTES: u64 = 4 * 1024 * 1024;

/// What was kept in `file`, or the default when there is none or it cannot be read.
pub(crate) fn read<T: DeserializeOwned + Default>(app: &AppHandle, file: &str) -> T {
    app.path()
        .app_data_dir()
        .map_or_else(|_| T::default(), |folder| read_from(&folder.join(file)))
}

fn read_from<T: DeserializeOwned + Default>(path: &Path) -> T {
    let mut text = String::new();
    let read =
        fs::File::open(path).and_then(|found| found.take(MAX_BYTES).read_to_string(&mut text));
    match read {
        Ok(_) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => T::default(),
    }
}

/// Replaces the file whole, so that a crash in the middle leaves the old one.
pub(crate) fn write<T: Serialize>(app: &AppHandle, file: &str, kept: &T) -> io::Result<()> {
    let folder = app.path().app_data_dir().map_err(io::Error::other)?;
    write_into(&folder, file, kept)
}

/// The new file is on the disk before it takes the old one's place: a cut of power right
/// after a bare rename can leave a file of the right size that holds only zeros.
fn write_into<T: Serialize>(folder: &Path, file: &str, kept: &T) -> io::Result<()> {
    fs::create_dir_all(folder)?;
    let draft = folder.join(format!("{file}.new"));
    let mut made = fs::File::create(&draft)?;
    made.write_all(&serde_json::to_vec(kept)?)?;
    made.sync_all()?;
    drop(made);
    fs::rename(draft, folder.join(file))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_list_is_read_back_whole() {
        let folder = std::env::temp_dir().join(format!("rutawave-kept-{}", std::process::id()));
        let kept: Vec<String> = (0..5000)
            .map(|number| format!("Пісня номер {number} — Виконавець"))
            .collect();
        write_into(&folder, "kept.json", &kept).expect("the folder can be written to");
        assert_eq!(read_from::<Vec<String>>(&folder.join("kept.json")), kept);
        let _left = fs::remove_dir_all(folder);
    }
}
