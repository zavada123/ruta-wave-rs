//! Taking the noise uploads add out of names, as the original does.

use std::sync::LazyLock;

use regex_lite::Regex;

/// Longest name kept, in characters.
const MAX_NAME: usize = 300;

/// Order matters, and each replaces its first match only.
const NOISE: [&str; 10] = [
    r"(?i)\s*(- topic)$",
    r"(?i)\s*vevo$",
    r"(?i)\s*[(|\[]official(.*?)[)|\]]",
    r"(?i)\s*[(|\[]((lyrics?|visualizer|audio)\s*(video)?)[)|\]]",
    r"(?i)\s*[(|\[](performance video)[)|\]]",
    r"(?i)\s*[(|\[](clip official)[)|\]]",
    r"(?i)\s*[(|\[](video version)[)|\]]",
    r"(?i)\s*[(|\[](HD|HQ)\s*?(?:audio)?[)|\]]$",
    r"(?i)\s*[(|\[](live)[)|\]]$",
    r"(?i)\s*[(|\[]4K\s*?(?:upgrade)?[)|\]]$",
];

static PATTERNS: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    NOISE
        .iter()
        .filter_map(|noise| Regex::new(noise).ok())
        .collect()
});

/// A name fit to show.
pub(crate) fn clean(name: &str) -> String {
    let mut name: String = name.chars().take(MAX_NAME).collect();
    for pattern in PATTERNS.iter() {
        name = pattern.replacen(&name, 1, "").into_owned();
    }
    name
}

#[cfg(test)]
mod tests {
    use super::{NOISE, PATTERNS, clean};

    #[test]
    fn every_pattern_compiles() {
        assert_eq!(PATTERNS.len(), NOISE.len());
    }

    #[test]
    fn noise_is_removed_and_names_stay() {
        for (given, expected) in [
            ("Океан Ельзи - Topic", "Океан Ельзи"),
            ("BeyonceVEVO", "Beyonce"),
            ("Song (Official Music Video)", "Song"),
            ("Song [Lyric Video]", "Song"),
            ("Song (Lyrics)", "Song"),
            ("Song (HD)", "Song"),
            ("Song (Live)", "Song"),
            ("Song [4K Upgrade]", "Song"),
            ("Live (Live at Wembley)", "Live (Live at Wembley)"),
            ("Обійми", "Обійми"),
        ] {
            assert_eq!(clean(given), expected, "{given}");
        }
    }
}
