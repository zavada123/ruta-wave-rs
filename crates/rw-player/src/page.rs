//! The addresses the player page loads and the calls it is sent.

use rw_domain::{PageId, PlaylistId, VideoId};
use url::Url;

const SITE: &str = "https://music.youtube.com/";
const HOST: &str = "music.youtube.com";

/// Whether the player window may show `url`: the music site over HTTPS and nothing else.
#[must_use]
pub fn is_player_navigation(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some(HOST) && url.port().is_none()
}

/// Where a track plays. Signed in, the address goes through the site's own account switch,
/// because the watch page keeps whichever account it used last.
pub(crate) fn watch_url(
    video: &VideoId,
    playlist: Option<&PlaylistId>,
    signed_in: bool,
    page_id: Option<&PageId>,
) -> Option<Url> {
    let mut url = Url::parse(SITE).ok()?;
    url.set_path("/watch");
    url.query_pairs_mut().append_pair("v", video.as_str());
    if let Some(playlist) = playlist {
        url.query_pairs_mut().append_pair("list", playlist.as_str());
    }
    if !signed_in {
        return Some(url);
    }
    let next = format!("/watch?{}", url.query()?);
    let mut through = Url::parse(SITE).ok()?;
    through.set_path("/signin");
    through
        .query_pairs_mut()
        .append_pair("action_handle_signin", "true")
        .append_pair("authuser", "0")
        // An account with channels would otherwise stop at a chooser.
        .append_pair("skip_identity_prompt", "true");
    if let Some(page_id) = page_id {
        // As a brand channel of the account instead of the personal profile.
        through
            .query_pairs_mut()
            .append_pair("pageid", page_id.as_str());
    }
    through.query_pairs_mut().append_pair("next", &next);
    Some(through)
}

/// The radio that follows a track picked on its own, so the queue does not end with it.
pub(crate) fn mix_of(video: &VideoId) -> Option<PlaylistId> {
    format!("RDAMVM{}", video.as_str()).parse().ok()
}

/// A call of one operation of the script in the page. Operation names are fixed words.
pub(crate) fn call(operation: &'static str, value: Option<f64>) -> String {
    let value = value.map_or_else(|| "null".to_owned(), |value| value.to_string());
    format!("window.__rwBridge?.run(\"{operation}\",{value})")
}

/// A call of an operation on one row of the queue, which must still hold `video`. A
/// [`VideoId`] holds nothing that could end the text.
pub(crate) fn on_row(operation: &'static str, index: u32, video: &VideoId) -> String {
    format!(
        "window.__rwBridge?.run(\"{operation}\",{index},\"{}\")",
        video.as_str()
    )
}

/// A call that takes the row at `index`, which must still hold `video`, to `to`.
pub(crate) fn move_row(index: u32, video: &VideoId, to: u32) -> String {
    format!(
        "window.__rwBridge?.run(\"move\",{index},\"{}\",{to})",
        video.as_str()
    )
}

/// The call that adds `videos` to the queue, out of `total` that were chosen.
pub(crate) fn add(videos: &[VideoId], next: bool, total: usize) -> String {
    let ids = videos
        .iter()
        .map(|video| format!("\"{}\"", video.as_str()))
        .collect::<Vec<_>>()
        .join(",");
    format!("window.__rwBridge?.add([{ids}],{next},{total})")
}
