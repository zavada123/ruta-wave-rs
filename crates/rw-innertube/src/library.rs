//! The signed-in person's playlists and library.

use rw_domain::artwork::image_url;
use rw_domain::catalog::{
    BrowseTarget, HistoryDay, HistoryEntry, Item, LibraryPage, LibrarySort, PodcastSection, Target,
    Token,
};
use serde_json::Value;

use crate::entity::{appended, episodes, two_column_sections};
use crate::items::{channel, item};
use crate::json::{list, string, text_at};
use crate::page::{continuation, section_list};

/// Lists the site keeps by itself that hold only episodes, which have no page of songs here.
const EPISODE_LISTS: [&str; 2] = ["VLSE", "VLRDPN"];

/// The playlists of the site's own side menu, in its order. A guest has none.
pub(crate) fn guide(answer: &Value) -> Vec<Item> {
    let mut entries = Vec::new();
    collect(answer, &mut entries);
    entries.into_iter().filter_map(playlist).collect()
}

/// Every side menu entry, however deep its section is folded.
fn collect<'a>(node: &'a Value, entries: &mut Vec<&'a Value>) {
    match node {
        Value::Object(fields) => {
            for (name, value) in fields {
                if name == "guideEntryRenderer" {
                    entries.push(value);
                } else {
                    collect(value, entries);
                }
            }
        }
        Value::Array(values) => {
            for value in values {
                collect(value, entries);
            }
        }
        _ => {}
    }
}

/// The entry as a playlist card, or `None` for an entry that leads elsewhere.
fn playlist(entry: &Value) -> Option<Item> {
    let browse_id = string(entry, "/navigationEndpoint/browseEndpoint/browseId")?;
    let playlist_id = browse_id.strip_prefix("VL")?;
    if EPISODE_LISTS.contains(&browse_id) {
        return None;
    }
    Some(Item {
        target: Target::Playlist {
            page: BrowseTarget {
                browse_id: browse_id.parse().ok()?,
                params: None,
            },
            playlist_id: playlist_id.parse().ok(),
        },
        title: text_at(entry, "/formattedTitle")?,
        // The owner, where the site names one.
        subtitle: text_at(entry, "/formattedSubtitle"),
        artists: Vec::new(),
        album: None,
        thumbnail: list(entry, "/thumbnail/thumbnails")
            .last()
            .and_then(|size| string(size, "/url"))
            .and_then(image_url),
        explicit: false,
        set_video_id: None,
        rating: None,
        duration: None,
        rank: None,
        stripe: None,
        available: true,
        description: None,
        played: None,
    })
}

/// Cards and rows of music. Buttons such as "New playlist" lead nowhere the app knows, and
/// episodes are not songs to like or queue.
fn entries(rows: &[Value]) -> Vec<Item> {
    rows.iter()
        .filter_map(item)
        .filter(|item| match &item.target {
            Target::Episode { .. } | Target::Link { .. } => false,
            Target::Playlist { page, .. } => !EPISODE_LISTS.contains(&page.browse_id.as_str()),
            _ => true,
        })
        .collect()
}

/// A part of the library, or the same part again in another order.
pub(crate) fn library(answer: &Value) -> Option<LibraryPage> {
    let sections = section_list(answer)?;
    let container = list(sections, "/contents").iter().find_map(|block| {
        let inner = block
            .pointer("/itemSectionRenderer/contents/0")
            .unwrap_or(block);
        inner
            .get("gridRenderer")
            .map(|grid| (grid, list(grid, "/items")))
            .or_else(|| {
                let shelf = inner.get("musicShelfRenderer")?;
                Some((shelf, list(shelf, "/contents")))
            })
    });
    Some(LibraryPage {
        sorts: sorts(sections),
        items: container.map_or_else(Vec::new, |(_, rows)| entries(rows)),
        continuation: container.and_then(|(node, _)| continuation(node)),
    })
}

/// The next rows of a part of the library.
pub(crate) fn more(answer: &Value) -> Option<LibraryPage> {
    let (node, rows) = answer
        .pointer("/continuationContents/gridContinuation")
        .map(|grid| (grid, list(grid, "/items")))
        .or_else(|| {
            let shelf = answer.pointer("/continuationContents/musicShelfContinuation")?;
            Some((shelf, list(shelf, "/contents")))
        })?;
    Some(LibraryPage {
        sorts: Vec::new(),
        items: entries(rows),
        continuation: continuation(node),
    })
}

/// One part of the podcasts page, from the page the site has for it.
pub(crate) fn podcasts(section: PodcastSection, answer: &Value) -> Option<LibraryPage> {
    match section {
        PodcastSection::Shows => library(answer).map(shows),
        PodcastSection::Episodes => {
            // Nothing set aside is a page without a list, not an unreadable one.
            let sections = two_column_sections(answer).or_else(|| section_list(answer));
            let rows = sections.and_then(|sections| {
                list(sections, "/contents")
                    .iter()
                    .find_map(|block| block.get("musicPlaylistShelfRenderer"))
            });
            Some(part(
                rows.map_or_else(Vec::new, |rows| episodes(list(rows, "/contents"))),
                rows.and_then(continuation),
            ))
        }
        PodcastSection::Channels => {
            // No list means no subscriptions.
            let rows = list(section_list(answer)?, "/contents")
                .iter()
                .find_map(|block| {
                    block
                        .pointer("/itemSectionRenderer/contents/0")
                        .unwrap_or(block)
                        .get("musicShelfRenderer")
                });
            Some(part(
                rows.map_or_else(Vec::new, |rows| channels(list(rows, "/contents"))),
                rows.and_then(continuation),
            ))
        }
    }
}

/// The next rows of one part of the podcasts page.
pub(crate) fn more_podcasts(section: PodcastSection, answer: &Value) -> Option<LibraryPage> {
    match section {
        PodcastSection::Shows => more(answer).map(shows),
        PodcastSection::Episodes => {
            let (rows, next) = appended(answer)?;
            Some(part(episodes(rows), next))
        }
        PodcastSection::Channels => {
            let rows = answer.pointer("/continuationContents/musicShelfContinuation")?;
            Some(part(channels(list(rows, "/contents")), continuation(rows)))
        }
    }
}

fn shows(mut page: LibraryPage) -> LibraryPage {
    page.sorts = Vec::new();
    page.items
        .retain(|item| matches!(item.target, Target::Podcast { .. }));
    page
}

fn channels(rows: &[Value]) -> Vec<Item> {
    rows.iter().filter_map(channel).collect()
}

fn part(items: Vec<Item>, continuation: Option<Token>) -> LibraryPage {
    LibraryPage {
        sorts: Vec::new(),
        items,
        continuation,
    }
}

/// The listening history, a shelf per day, in the site's order.
pub(crate) fn history(answer: &Value) -> Option<Vec<HistoryDay>> {
    let sections = section_list(answer)?;
    Some(
        list(sections, "/contents")
            .iter()
            .filter_map(|block| block.get("musicShelfRenderer"))
            .filter_map(day)
            .collect(),
    )
}

fn day(shelf: &Value) -> Option<HistoryDay> {
    let entries: Vec<HistoryEntry> = list(shelf, "/contents")
        .iter()
        .filter_map(|row| {
            let item = item(row).filter(|item| matches!(item.target, Target::Song { .. }))?;
            Some(HistoryEntry {
                item,
                removal: removal(row),
            })
        })
        .collect();
    (!entries.is_empty()).then(|| HistoryDay {
        title: text_at(shelf, "/title").unwrap_or_default(),
        entries,
    })
}

/// What takes a row out of the history. Found by its icon: the label is translated.
fn removal(row: &Value) -> Option<Token> {
    list(
        row,
        "/musicResponsiveListItemRenderer/menu/menuRenderer/items",
    )
    .iter()
    .filter_map(|entry| entry.get("menuServiceItemRenderer"))
    .find(|entry| string(entry, "/icon/iconType") == Some("REMOVE_FROM_HISTORY"))
    .and_then(|entry| string(entry, "/serviceEndpoint/feedbackEndpoint/feedbackToken"))
    .and_then(|token| token.parse().ok())
}

/// The orders in the sort button above the list.
fn sorts(sections: &Value) -> Vec<LibrarySort> {
    list(sections, "/header/musicSideAlignedItemRenderer/endItems")
        .iter()
        .filter_map(|end| end.get("musicSortFilterButtonRenderer"))
        .flat_map(|button| {
            let current = text_at(button, "/title");
            list(button, "/menu/musicMultiSelectMenuRenderer/options")
                .iter()
                .filter_map(move |option| {
                    let entry = option.get("musicMultiSelectMenuItemRenderer")?;
                    let title = text_at(entry, "/title")?;
                    let token: Token = list(entry, "/selectedCommand/commandExecutorCommand/commands")
                        .iter()
                        .find_map(|command| {
                            string(
                                command,
                                "/browseSectionListReloadEndpoint/continuation/reloadContinuationData/continuation",
                            )
                        })?
                        .parse()
                        .ok()?;
                    Some(LibrarySort {
                        selected: current.as_ref() == Some(&title),
                        title,
                        token,
                    })
                })
        })
        .collect()
}
