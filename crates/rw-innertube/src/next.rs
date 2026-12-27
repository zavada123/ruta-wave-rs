//! What the site tells about a track that plays: the list it came from, its words and what
//! is related to it.

use rw_domain::VideoId;
use rw_domain::catalog::{
    About, BrowseTarget, PlainLyrics, QueueChip, Rating, Related, TimedLine, TimedLyrics,
    TrackDetails,
};
use serde_json::Value;

use crate::json::{list, string, text_at};
use crate::page;

const TABS: &str = "/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer\
/watchNextTabbedResultsRenderer/tabs";
const QUEUE: &str = "/tabRenderer/content/musicQueueRenderer";
const PANEL: &str = "/content/playlistPanelRenderer";
const PAGE_TYPE: &str = "/tabRenderer/endpoint/browseEndpoint\
/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType";
const TIMED: &str = "/contents/elementRenderer/newElement/type/componentType/model";

/// The queue of an answer of `next`.
fn queue(answer: &Value) -> Option<&Value> {
    list(answer, TABS).first()?.pointer(QUEUE)
}

/// The first track of the queue in an answer of `next`.
pub(crate) fn first_track(answer: &Value) -> Option<VideoId> {
    let rows = list(queue(answer)?.pointer(PANEL)?, "/contents");
    rows.iter().find_map(|row| {
        let video = row.get("playlistPanelVideoRenderer").or_else(|| {
            row.pointer(
                "/playlistPanelVideoWrapperRenderer/primaryRenderer/playlistPanelVideoRenderer",
            )
        })?;
        string(video, "/videoId")?.parse().ok()
    })
}

/// The tracks in an answer of `get_queue`, in order.
pub(crate) fn queued_tracks(answer: &Value) -> Vec<VideoId> {
    list(answer, "/queueDatas")
        .iter()
        .filter_map(|data| {
            let row = data.get("content")?;
            let video = row.get("playlistPanelVideoRenderer").or_else(|| {
                row.pointer(
                    "/playlistPanelVideoWrapperRenderer/primaryRenderer/playlistPanelVideoRenderer",
                )
            })?;
            string(video, "/videoId")?.parse().ok()
        })
        .collect()
}

/// The tab of the track page that leads to a page of this type.
fn tab<'a>(answer: &'a Value, page_type: &str) -> Option<&'a Value> {
    list(answer, TABS)
        .iter()
        .find(|tab| string(tab, PAGE_TYPE) == Some(page_type))?
        .get("tabRenderer")
}

fn target(tab: &Value) -> Option<BrowseTarget> {
    tab.pointer("/endpoint/browseEndpoint")
        .and_then(crate::items::browse_target)
}

fn chips(queue: &Value) -> Vec<QueueChip> {
    list(queue, "/subHeaderChipCloud/chipCloudRenderer/chips")
        .iter()
        .filter_map(|block| {
            let chip = block.get("chipCloudChipRenderer")?;
            Some(QueueChip {
                title: text_at(chip, "/text")?,
                selected: chip.get("isSelected").and_then(Value::as_bool) == Some(true),
                playlist_id: string(
                    chip,
                    "/navigationEndpoint/queueUpdateCommand/fetchContentsCommand\
                     /watchEndpoint/playlistId",
                )?
                .parse()
                .ok()?,
            })
        })
        .collect()
}

/// The page of the list the queue came from. Radios have none.
fn source(panel: &Value) -> Option<BrowseTarget> {
    let playlist = string(panel, "/playlistId")?;
    if !(playlist.starts_with("PL") || playlist.starts_with("OLAK")) {
        return None;
    }
    Some(BrowseTarget {
        browse_id: format!("VL{playlist}").parse().ok()?,
        params: None,
    })
}

/// What an answer of `next` tells beside the queue itself, which the player page reports.
pub(crate) fn details(answer: &Value) -> Option<TrackDetails> {
    let queue = queue(answer)?;
    Some(TrackDetails {
        playing_from: text_at(queue, "/header/musicQueueHeaderRenderer/subtitle"),
        source: queue.pointer(PANEL).and_then(source),
        chips: chips(queue),
        // A song without words has the tab switched off. The related one is at times switched
        // off too, and its page still answers.
        lyrics: tab(answer, "MUSIC_PAGE_TYPE_TRACK_LYRICS")
            .filter(|tab| tab.get("unselectable").and_then(Value::as_bool) != Some(true))
            .and_then(target),
        related: tab(answer, "MUSIC_PAGE_TYPE_TRACK_RELATED").and_then(target),
        rating: rating(answer),
    })
}

/// The rating the like button over the video shows. Only the button of the track that was
/// asked about counts, so that a rating is never read for another one.
fn rating(answer: &Value) -> Option<Rating> {
    let served = string(answer, "/currentVideoEndpoint/watchEndpoint/videoId")?;
    let button = list(answer, "/playerOverlays/playerOverlayRenderer/actions")
        .iter()
        .filter_map(|action| action.get("likeButtonRenderer"))
        .find(|button| string(button, "/target/videoId") == Some(served))?;
    match string(button, "/likeStatus")? {
        "LIKE" => Some(Rating::Like),
        "DISLIKE" => Some(Rating::Dislike),
        "INDIFFERENT" => Some(Rating::Indifferent),
        _ => None,
    }
}

/// What a lyrics page holds.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Words {
    /// The words.
    Some(PlainLyrics),
    /// The site says it has none.
    None,
}

/// The words of a lyrics page; `None` when the answer is something else.
pub(crate) fn plain_lyrics(answer: &Value) -> Option<Words> {
    let shelf =
        answer.pointer("/contents/sectionListRenderer/contents/0/musicDescriptionShelfRenderer");
    if let Some(words) = shelf.and_then(|shelf| text_at(shelf, "/description")) {
        return Some(Words::Some(PlainLyrics {
            text: words.replace("\r\n", "\n"),
            source: shelf.and_then(|shelf| text_at(shelf, "/footer")),
        }));
    }
    answer
        .pointer("/contents/messageRenderer")
        .map(|_| Words::None)
}

fn milliseconds(cue: &Value, key: &str) -> Option<u32> {
    cue.get(key)?.as_str()?.parse().ok()
}

/// The timed words the mobile client gets: `None` when there are none, or no times for them.
pub(crate) fn timed_lyrics(answer: &Value) -> Option<TimedLyrics> {
    let data = answer
        .pointer(TIMED)?
        .pointer("/timedLyricsModel/lyricsData")?;
    let mut lines = Vec::new();
    for row in list(data, "/timedLyricsData") {
        // A line without a time means the words are not timed at all.
        let cue = row.get("cueRange")?;
        let start_ms = milliseconds(cue, "startTimeMilliseconds")?;
        let text = string(row, "/lyricLine")?.trim();
        if !text.is_empty() {
            lines.push(TimedLine {
                text: text.to_owned(),
                start_ms,
                end_ms: milliseconds(cue, "endTimeMilliseconds"),
            });
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    let starts: Vec<u32> = lines.iter().skip(1).map(|line| line.start_ms).collect();
    for (index, line) in lines.iter_mut().enumerate() {
        let next = starts.get(index).copied();
        // A line ends where it says, and no later than the next one begins.
        let end = line.end_ms.filter(|end| *end > line.start_ms).or(next);
        line.end_ms = match (end, next) {
            (Some(end), Some(next)) => Some(end.min(next)),
            (end, _) => end,
        };
    }
    (!lines.is_empty()).then(|| TimedLyrics {
        lines,
        source: string(data, "/sourceMessage").map(str::to_owned),
    })
}

/// The page of what is related to a track.
pub(crate) fn related(answer: &Value) -> Option<Related> {
    // At times the site answers that there is nothing, and at times that answer is wrong:
    // asking again may bring the page.
    if answer.get("contents").is_none() || answer.pointer("/contents/messageRenderer").is_some() {
        return Some(Related::default());
    }
    let sections = page::section_list(answer)?;
    let blocks = list(sections, "/contents");
    let about = blocks.iter().find_map(|block| {
        let shelf = block.get("musicDescriptionShelfRenderer")?;
        Some(About {
            title: text_at(shelf, "/header"),
            text: text_at(shelf, "/description")?,
        })
    });
    Some(Related {
        shelves: blocks.iter().filter_map(page::shelf).collect(),
        about,
    })
}
