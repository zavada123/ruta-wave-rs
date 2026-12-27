//! Who is signed in, and whom the Google account can act as.

use serde::Serialize;
use specta::Type;

use crate::PageId;

/// The profile or channel in use, as its menu shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    /// Its name.
    pub name: String,
    /// Its handle, as `@name`.
    pub handle: Option<String>,
    /// Its picture.
    pub avatar: Option<String>,
}

/// The personal profile, or a brand channel of the account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    /// Its name.
    pub name: String,
    /// Its picture.
    pub avatar: Option<String>,
    /// The channel's number; the personal profile has none.
    pub page_id: Option<PageId>,
}

/// The personal profile and the channels of an account.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Identities {
    /// The personal profile first.
    pub list: Vec<Identity>,
    /// Whether every entry of the site's list could be read. Only then does a channel that
    /// is missing from the list count as gone.
    pub complete: bool,
}
