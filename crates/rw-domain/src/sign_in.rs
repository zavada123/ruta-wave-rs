//! Where the sign-in window may go, and when a sign-in is over. Ported from the original.

use url::Url;

use crate::google_domains::SUPPORTED_DOMAINS;

/// The page a sign-in starts on: an ordinary web sign-in that returns to the music site.
pub const SIGN_IN_URL: &str = "https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F";

/// The site whose session the app uses.
pub const MUSIC_URL: &str = "https://music.youtube.com/";

/// The cookie that is there only once someone is signed in.
pub const SESSION_COOKIE: &str = "SAPISID";

/// Hosts the sign-in window may show.
const ALLOWED_HOSTS: [&str; 9] = [
    "accounts.google.com",
    "accounts.youtube.com",
    "consent.google.com",
    "consent.youtube.com",
    "music.youtube.com",
    "www.youtube.com",
    "myaccount.google.com",
    "www.google.com",
    "gds.google.com",
];

/// Whether the sign-in window's main frame may load `url`.
///
/// HTTPS on a listed host, or the one step Google takes on a country domain to set its cookie.
#[must_use]
pub fn is_allowed_navigation(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url
            .host_str()
            .is_some_and(|host| ALLOWED_HOSTS.contains(&host) || is_country_cookie_step(url, host))
}

fn is_country_cookie_step(url: &Url, host: &str) -> bool {
    url.path() == "/accounts/SetSID"
        && host
            .strip_prefix("accounts.")
            .is_some_and(|domain| SUPPORTED_DOMAINS.contains(&domain))
}

/// Whether Google refused to sign in from this window.
#[must_use]
pub fn is_rejection(url: &Url) -> bool {
    url.host_str() == Some("accounts.google.com")
        && (url.path().contains("/rejected") || url.as_str().contains("disallowed_useragent"))
}

/// Whether `url` is the music site itself.
#[must_use]
pub fn is_music_site(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some("music.youtube.com")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(text: &str) -> bool {
        is_allowed_navigation(&Url::parse(text).unwrap())
    }

    #[test]
    fn the_sign_in_page_and_the_music_site_are_allowed() {
        assert!(allowed(SIGN_IN_URL));
        assert!(allowed(MUSIC_URL));
    }

    #[test]
    fn a_country_domain_is_allowed_only_for_its_cookie_step() {
        assert!(allowed(
            "https://accounts.google.com.ua/accounts/SetSID?x=1"
        ));
        assert!(!allowed("https://accounts.google.com.ua/ServiceLogin"));
        assert!(!allowed("https://accounts.google.evil/accounts/SetSID"));
    }

    #[test]
    fn look_alikes_other_ports_and_plain_http_are_blocked() {
        for text in [
            "http://accounts.google.com/",
            "https://accounts.google.com:444/",
            "https://accounts.google.com.evil.example/",
            "https://evil.example/?u=accounts.google.com",
            "https://accounts.google.com@evil.example/",
            "data:text/html,hi",
        ] {
            assert!(!allowed(text), "{text}");
        }
    }

    #[test]
    fn a_refusal_is_recognised() {
        let rejected = |text: &str| is_rejection(&Url::parse(text).unwrap());
        assert!(rejected(
            "https://accounts.google.com/v3/signin/rejected?x=1"
        ));
        assert!(!rejected(
            "https://accounts.google.com/v3/signin/identifier"
        ));
    }

    #[test]
    fn only_the_music_site_counts_as_arrived() {
        let music = |text: &str| is_music_site(&Url::parse(text).unwrap());
        assert!(music("https://music.youtube.com/library"));
        assert!(!music("https://www.youtube.com/"));
        assert!(!music("http://music.youtube.com/"));
    }
}
