//! Identifiers that arrive from the network and are checked once, at the boundary.

use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Serialize};
use specta::Type;

/// Longest identifier accepted.
const MAX_LEN: usize = 64;

/// The text is not a usable identifier.
///
/// The rejected text is left out on purpose, so that it cannot end up in a log.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("expected 1 to {MAX_LEN} characters from A-Z, a-z, 0-9, '_' and '-'")]
pub struct InvalidId;

fn is_valid(text: &str) -> bool {
    (1..=MAX_LEN).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

macro_rules! id_type {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
        #[serde(try_from = "String", into = "String")]
        #[specta(type = String)]
        pub struct $name(Box<str>);

        impl $name {
            /// The identifier as text.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = InvalidId;

            fn try_from(value: String) -> Result<Self, Self::Error> {
                if is_valid(&value) {
                    Ok(Self(value.into_boxed_str()))
                } else {
                    Err(InvalidId)
                }
            }
        }

        impl FromStr for $name {
            type Err = InvalidId;

            fn from_str(text: &str) -> Result<Self, Self::Err> {
                if is_valid(text) {
                    Ok(Self(text.into()))
                } else {
                    Err(InvalidId)
                }
            }
        }

        impl From<$name> for String {
            fn from(id: $name) -> Self {
                id.0.into()
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str(&self.0)
            }
        }
    };
}

id_type!(
    /// A single track or video.
    VideoId
);
id_type!(
    /// A playlist.
    PlaylistId
);
id_type!(
    /// A page of the catalogue: an album, an artist or a shelf.
    BrowseId
);
id_type!(
    /// A channel to subscribe to. An artist's page has another identifier.
    ChannelId
);

/// A brand channel of a Google account, as the site names it: digits only, so that it can go
/// into a header and an address as it is.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(try_from = "String", into = "String")]
#[specta(type = String)]
pub struct PageId(Box<str>);

impl PageId {
    /// The identifier as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl FromStr for PageId {
    type Err = InvalidId;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        if (1..=MAX_LEN).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_digit()) {
            Ok(Self(text.into()))
        } else {
            Err(InvalidId)
        }
    }
}

impl TryFrom<String> for PageId {
    type Error = InvalidId;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        value.parse()
    }
}

impl From<PageId> for String {
    fn from(id: PageId) -> Self {
        id.0.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_the_shapes_in_use() {
        for text in ["dQw4w9WgXcQ", "PLx-_0123", "FEmusic_home"] {
            assert_eq!(
                text.parse::<BrowseId>().map(String::from),
                Ok(text.to_owned())
            );
        }
    }

    #[test]
    fn accepts_exactly_the_maximum_length() {
        "a".repeat(MAX_LEN).parse::<VideoId>().unwrap();
        assert_eq!("a".repeat(MAX_LEN + 1).parse::<VideoId>(), Err(InvalidId));
    }

    #[test]
    fn rejects_text_that_could_break_out_of_a_request_or_script() {
        for text in [
            "", "a b", "a'b", "a\"b", "a/b", "a?b=c", "a&b", "<x>", "é", "a\n",
        ] {
            assert_eq!(text.parse::<VideoId>(), Err(InvalidId), "{text:?}");
        }
    }

    #[test]
    fn a_channel_is_named_by_digits_alone() {
        "123456789012345678901".parse::<PageId>().unwrap();
        for text in ["", "12a", "-5", "1 2", "12\n", "١٢٣"] {
            assert_eq!(text.parse::<PageId>(), Err(InvalidId), "{text:?}");
        }
    }

    #[test]
    fn deserialization_applies_the_same_check() {
        let accepted: Result<PlaylistId, _> = serde_json::from_str("\"PL123\"");
        assert_eq!(
            accepted.map(|id| id.to_string()).ok().as_deref(),
            Some("PL123")
        );

        let rejected: Result<PlaylistId, _> = serde_json::from_str("\"PL 123\"");
        rejected.unwrap_err();
    }
}
