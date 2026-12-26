//! Browsing and searching, as the signed-in person or as a guest.

use rw_domain::catalog::{BrowseTarget, CountryCode, Page, Query, SearchPage, Token};
use rw_innertube::{Client, Error};
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, Manager};

use crate::auth;

/// The language of titles and of the site's own texts; the interface is Ukrainian.
const LANGUAGE: &str = "uk";
/// Used when Windows names no region.
const DEFAULT_REGION: &str = "UA";

/// The client the app uses for as long as it runs.
pub(crate) fn client() -> Result<Client, Error> {
    let region = sys_locale::get_locale().and_then(|locale| region_of(&locale));
    Client::new(LANGUAGE, region.as_deref().unwrap_or(DEFAULT_REGION))
}

/// "UA" out of "uk-UA".
fn region_of(locale: &str) -> Option<String> {
    locale
        .split(['-', '_', '.'])
        .skip(1)
        .find(|part| part.len() == 2 && part.bytes().all(|byte| byte.is_ascii_uppercase()))
        .map(str::to_owned)
}

/// Why something could not be shown.
#[derive(Debug, Clone, Copy, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Failure {
    /// `YouTube Music` could not be reached or refused to answer.
    Network,
    /// Private, deleted or never there.
    Unavailable,
    /// The sign-in is no longer accepted.
    SessionEnded,
    /// The answer, or the app itself, was not as expected.
    Unexpected,
}

impl From<Error> for Failure {
    fn from(error: Error) -> Self {
        match error {
            Error::Network | Error::Status(_) => Self::Network,
            Error::Unavailable => Self::Unavailable,
            Error::Unauthorized => Self::SessionEnded,
            Error::TooLarge | Error::Unreadable => Self::Unexpected,
        }
    }
}

/// A catalogue page, or why there is none.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PageReply {
    /// The page.
    Loaded {
        /// What it holds.
        page: Box<Page>,
    },
    /// No page.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// Search results, or why there are none.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum SearchReply {
    /// The results.
    Loaded {
        /// What was found.
        page: Box<SearchPage>,
    },
    /// No results.
    Failed {
        /// Why.
        reason: Failure,
    },
}

impl From<Result<Page, Failure>> for PageReply {
    fn from(outcome: Result<Page, Failure>) -> Self {
        match outcome {
            Ok(page) => Self::Loaded {
                page: Box::new(page),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

impl From<Result<SearchPage, Failure>> for SearchReply {
    fn from(outcome: Result<SearchPage, Failure>) -> Self {
        match outcome {
            Ok(page) => Self::Loaded {
                page: Box::new(page),
            },
            Err(reason) => Self::Failed { reason },
        }
    }
}

/// Shows a page; `country` picks whose charts.
#[tauri::command]
pub(crate) async fn browse(
    app: AppHandle,
    target: BrowseTarget,
    country: Option<CountryCode>,
) -> PageReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client
            .browse(&target, country.as_ref(), session.as_ref())
            .await?)
    }
    .await
    .into()
}

/// The next part of a page.
#[tauri::command]
pub(crate) async fn browse_more(app: AppHandle, token: Token) -> PageReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.browse_more(&token, session.as_ref()).await?)
    }
    .await
    .into()
}

/// Searches, optionally with a filter.
#[tauri::command]
pub(crate) async fn search(app: AppHandle, query: Query, filter: Option<Token>) -> SearchReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client
            .search(&query, filter.as_ref(), session.as_ref())
            .await?)
    }
    .await
    .into()
}

/// The next part of filtered search results.
#[tauri::command]
pub(crate) async fn search_more(app: AppHandle, token: Token) -> SearchReply {
    let client = app.state::<Client>();
    async {
        let session = auth::credentials(&app).map_err(|_cause| Failure::Unexpected)?;
        Ok(client.search_more(&token, session.as_ref()).await?)
    }
    .await
    .into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_region_out_of_a_locale() {
        assert_eq!(region_of("uk-UA").as_deref(), Some("UA"));
        assert_eq!(region_of("en_US.UTF-8").as_deref(), Some("US"));
        assert_eq!(region_of("zh-Hant-TW").as_deref(), Some("TW"));
        assert_eq!(region_of("uk"), None);
    }
}
