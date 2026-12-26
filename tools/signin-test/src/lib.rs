//! Pure rules of the sign-in test, kept apart from the window code so they can be tested on any OS.

use url::Url;

/// The page the original `RutaWave` opens to sign in.
pub const SIGN_IN_URL: &str = "https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F";

/// Where a signed-in session ends up.
pub const MUSIC_URL: &str = "https://music.youtube.com/";

/// Hosts the sign-in flow may visit in the main frame.
const ALLOWED_HOSTS: [&str; 11] = [
    "accounts.google.com",
    "accounts.youtube.com",
    "consent.google.com",
    "consent.youtube.com",
    "music.youtube.com",
    "www.youtube.com",
    "myaccount.google.com",
    "www.google.com",
    "gds.google.com",
    // Google finishes a sign-in on a country domain.
    "accounts.google.com.ua",
    "accounts.google.pl",
];

/// Whether the main frame may load `url`: HTTPS on one of the listed hosts only.
#[must_use]
pub fn is_allowed_navigation(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url
            .host_str()
            .is_some_and(|host| ALLOWED_HOSTS.contains(&host))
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

/// `url` without its query and fragment, which can carry tokens.
#[must_use]
pub fn redacted(url: &Url) -> String {
    format!(
        "{}://{}{}",
        url.scheme(),
        url.host_str().unwrap_or("?"),
        url.path()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Option<Url> {
        Url::parse(text).ok()
    }

    fn allowed(text: &str) -> bool {
        url(text).is_some_and(|u| is_allowed_navigation(&u))
    }

    #[test]
    fn sign_in_page_is_allowed() {
        assert!(allowed(SIGN_IN_URL));
        assert!(allowed(MUSIC_URL));
        assert!(allowed(
            "https://accounts.google.com.ua/accounts/SetSID?x=1"
        ));
    }

    #[test]
    fn look_alikes_and_plain_http_are_blocked() {
        assert!(!allowed("http://accounts.google.com/"));
        assert!(!allowed("https://accounts.google.com.evil.example/"));
        assert!(!allowed("https://evil.example/accounts.google.com"));
        assert!(!allowed("https://music.youtube.com:8443/"));
    }

    #[test]
    fn google_rejection_is_detected() {
        let rejected = url("https://accounts.google.com/v3/signin/rejected?rrk=46");
        assert!(rejected.is_some_and(|u| is_rejection(&u)));
        let normal = url("https://accounts.google.com/v3/signin/identifier?flowName=x");
        assert!(normal.is_some_and(|u| !is_rejection(&u)));
    }

    #[test]
    fn redaction_drops_query_and_fragment() {
        let full = url("https://accounts.google.com/v3/signin/challenge?TL=secret#frag");
        assert_eq!(
            full.map(|u| redacted(&u)),
            Some("https://accounts.google.com/v3/signin/challenge".to_owned())
        );
    }
}
