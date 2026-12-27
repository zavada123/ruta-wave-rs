//! What a person writes into a playlist of their own.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::catalog::Token;
use crate::{InvalidId, VideoId};

/// Longest title, in characters.
pub const MAX_TITLE_LEN: usize = 150;

/// Longest description, in characters.
const MAX_DESCRIPTION_LEN: usize = 5000;

/// The text cannot be a playlist's title or description.
///
/// The rejected text is left out on purpose, so that it cannot end up in a log.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("text is empty, too long or holds control characters")]
pub struct InvalidText;

/// The name of a playlist: 1 to 150 characters on one line, without space around them.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(try_from = "String")]
#[specta(type = String)]
pub struct PlaylistTitle(Box<str>);

impl PlaylistTitle {
    /// The title as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for PlaylistTitle {
    type Error = InvalidText;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        let title = value.trim();
        let fits = (1..=MAX_TITLE_LEN).contains(&title.chars().count());
        if fits && !title.chars().any(char::is_control) {
            Ok(Self(title.into()))
        } else {
            Err(InvalidText)
        }
    }
}

/// What a playlist says about itself, on as many lines as it likes; it may be empty.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, Type)]
#[serde(try_from = "String")]
#[specta(type = String)]
pub struct PlaylistDescription(Box<str>);

impl PlaylistDescription {
    /// The description as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for PlaylistDescription {
    type Error = InvalidText;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        let fits = value.chars().count() <= MAX_DESCRIPTION_LEN;
        let plain = value
            .chars()
            .all(|one| !one.is_control() || matches!(one, '\n' | '\r' | '\t'));
        if fits && plain {
            Ok(Self(value.into_boxed_str()))
        } else {
            Err(InvalidText)
        }
    }
}

/// Who can see a playlist.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Privacy {
    /// Anyone can find it.
    Public,
    /// Anyone with the link can see it.
    Unlisted,
    /// Only its owner.
    Private,
}

/// What to change about a playlist; what is absent stays as it is.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistChanges {
    /// Its new name.
    pub title: Option<PlaylistTitle>,
    /// Its new words about itself.
    pub description: Option<PlaylistDescription>,
    /// Who can see it from now on.
    pub privacy: Option<Privacy>,
}

/// A playlist about to be made.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistDraft {
    /// Its name.
    pub title: PlaylistTitle,
    /// What it says about itself.
    pub description: PlaylistDescription,
    /// Who can see it.
    pub privacy: Privacy,
    /// The tracks it starts with.
    pub video_ids: Vec<VideoId>,
}

/// One place in a playlist. The same track has another one in every playlist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistRow {
    /// The track.
    pub video_id: VideoId,
    /// The place's own name, which removing it asks for.
    pub set_video_id: Token,
}

/// Puts a place of a playlist in front of another one, or at the end.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistMove {
    /// The place that moves.
    pub set_video_id: Token,
    /// The one it comes before; none for the end of the list.
    #[serde(default)]
    pub successor: Option<Token>,
}

impl TryFrom<(&str, &str)> for PlaylistRow {
    type Error = InvalidId;

    fn try_from((video_id, set_video_id): (&str, &str)) -> Result<Self, Self::Error> {
        Ok(Self {
            video_id: video_id.parse()?,
            set_video_id: set_video_id.parse().map_err(|_cause| InvalidId)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn title(text: &str) -> Option<String> {
        PlaylistTitle::try_from(text.to_owned())
            .ok()
            .map(|title| title.as_str().to_owned())
    }

    #[test]
    fn a_title_is_trimmed_and_counted_in_characters() {
        assert_eq!(title("  Дорога \n").as_deref(), Some("Дорога"));
        assert!(title(&"є".repeat(MAX_TITLE_LEN)).is_some());
        assert_eq!(title(&"є".repeat(MAX_TITLE_LEN + 1)), None);
        for rejected in ["", "   ", "a\nb", "a\u{0}b"] {
            assert_eq!(title(rejected), None, "{rejected:?}");
        }
    }

    #[test]
    fn a_description_may_be_empty_or_run_over_lines() {
        for accepted in ["", "one\ntwo\r\n\tthree"] {
            PlaylistDescription::try_from(accepted.to_owned()).unwrap();
        }
        for rejected in ["a\u{0}".to_owned(), "x".repeat(MAX_DESCRIPTION_LEN + 1)] {
            PlaylistDescription::try_from(rejected).unwrap_err();
        }
    }
}
