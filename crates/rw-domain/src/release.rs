//! The releases of the app, as GitHub lists them.

use semver::Version;
use serde::{Deserialize, Serialize};
use specta::Type;

/// Where releases are shown to people; no other address is taken from the list.
const PAGES: &str = "https://github.com/zavada123/ruta-wave-rs/releases/";

/// A published release of the app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct Release {
    /// Its version, without the `v` of its tag.
    pub version: String,
    /// The page to get it from.
    pub page: String,
}

impl Release {
    /// Whether it still is newer than `current`, as one noted before an update is not.
    #[must_use]
    pub fn is_after(&self, current: &Version) -> bool {
        Version::parse(&self.version).is_ok_and(|version| version > *current)
    }
}

#[derive(Deserialize)]
struct Listed {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

/// The newest release after `current` in GitHub's list, unfinished ones only for `betas`.
/// `None` means the app is up to date.
///
/// # Errors
///
/// When the answer is not a list of releases.
pub fn newest_after(
    answer: &[u8],
    current: &Version,
    betas: bool,
) -> Result<Option<Release>, serde_json::Error> {
    let listed: Vec<Listed> = serde_json::from_slice(answer)?;
    Ok(listed
        .into_iter()
        .filter(|release| !release.draft && release.html_url.starts_with(PAGES))
        .filter_map(|release| {
            let tag = release.tag_name.strip_prefix('v');
            let version = Version::parse(tag.unwrap_or(&release.tag_name)).ok()?;
            let unfinished = release.prerelease || !version.pre.is_empty();
            (version > *current && (betas || !unfinished)).then_some((version, release.html_url))
        })
        .max_by(|(one, _), (other, _)| one.cmp(other))
        .map(|(version, page)| Release {
            version: version.to_string(),
            page,
        }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(tag: &str, draft: bool, prerelease: bool) -> String {
        format!(
            r#"{{"tag_name":"{tag}","html_url":"{PAGES}tag/{tag}","draft":{draft},"prerelease":{prerelease}}}"#
        )
    }

    fn newest(entries: &[String], current: &str, betas: bool) -> Option<String> {
        let answer = format!("[{}]", entries.join(","));
        let current = Version::parse(current).unwrap();
        newest_after(answer.as_bytes(), &current, betas)
            .unwrap()
            .map(|release| release.version)
    }

    #[test]
    fn the_newest_finished_release_is_offered() {
        let listed = [
            entry("v0.2.0", false, false),
            entry("v0.10.0", false, false),
            entry("v0.11.0", true, false),
            entry("v0.12.0", false, true),
            entry("v0.13.0-beta.1", false, false),
            entry("nightly", false, false),
        ];
        assert_eq!(newest(&listed, "0.1.0", false).as_deref(), Some("0.10.0"));
        assert_eq!(
            newest(&listed, "0.1.0", true).as_deref(),
            Some("0.13.0-beta.1")
        );
        assert_eq!(newest(&listed, "0.10.0", false), None);
        assert_eq!(newest(&[], "0.1.0", true), None);
    }

    #[test]
    fn a_page_elsewhere_is_not_offered() {
        let answer = r#"[{"tag_name":"v9.0.0","html_url":"https://example.com/releases/"}]"#;
        let current = Version::new(0, 1, 0);
        assert_eq!(
            newest_after(answer.as_bytes(), &current, false).unwrap(),
            None
        );
        newest_after(b"{}", &current, false).unwrap_err();
    }
}
