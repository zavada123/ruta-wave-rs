//! Which pictures the app may show. The content policy of the window allows the same places.

use url::Url;

/// The address of a picture from one of `YouTube`'s picture hosts, made absolute.
/// `None` for anything else.
#[must_use]
pub fn image_url(address: &str) -> Option<String> {
    let absolute = match address.strip_prefix("//") {
        Some(rest) => format!("https://{rest}"),
        None => address.to_owned(),
    };
    let url = Url::parse(&absolute).ok()?;
    let host = url.host_str()?;
    let allowed = host.ends_with(".googleusercontent.com")
        || host.ends_with(".ggpht.com")
        || host == "i.ytimg.com"
        || host == "www.gstatic.com"
        // The covers of personal mixes are drawn by the music site itself.
        || (host == "music.youtube.com" && url.path().starts_with("/image/"));
    (url.scheme() == "https" && url.port().is_none() && allowed).then(|| url.into())
}

#[cfg(test)]
mod tests {
    use super::image_url;

    #[test]
    fn only_youtube_pictures_pass() {
        for good in [
            "https://lh3.googleusercontent.com/a=w226",
            "//yt3.ggpht.com/b",
            "https://i.ytimg.com/vi/x/hq.jpg",
            "https://music.youtube.com/image/mixart?r=abc",
        ] {
            assert!(image_url(good).is_some(), "{good}");
        }
        for bad in [
            "http://lh3.googleusercontent.com/a",
            "https://evil.example/a",
            "https://googleusercontent.com.evil.example/a",
            "https://lh3.googleusercontent.com:444/a",
            "javascript:alert(1)",
            "https://music.youtube.com/watch?v=a",
            "https://music.youtube.com/image/../watch",
        ] {
            assert_eq!(image_url(bad), None, "{bad}");
        }
    }
}
