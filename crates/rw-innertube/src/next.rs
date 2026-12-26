//! What the site queues for a target: only the first track is needed so far.

use rw_domain::VideoId;
use serde_json::Value;

use crate::json::{list, string};

const QUEUE: &str = "/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer\
/watchNextTabbedResultsRenderer/tabs/0/tabRenderer/content/musicQueueRenderer/content\
/playlistPanelRenderer/contents";

/// The first track of the queue in an answer of `next`.
pub(crate) fn first_track(answer: &Value) -> Option<VideoId> {
    list(answer, QUEUE).iter().find_map(|row| {
        let video = row.get("playlistPanelVideoRenderer").or_else(|| {
            row.pointer(
                "/playlistPanelVideoWrapperRenderer/primaryRenderer/playlistPanelVideoRenderer",
            )
        })?;
        string(video, "/videoId")?.parse().ok()
    })
}
