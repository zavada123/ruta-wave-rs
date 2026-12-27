//! The pages of albums, artists, playlists and podcast shows.

use rw_domain::PlaylistId;
use rw_domain::catalog::{
    ArtistPage, Bookmark, BrowseTarget, Entity, Header, Item, ListPart, Owner, Target, Token, Watch,
};
use rw_domain::playlist::Privacy;
use serde_json::Value;

use crate::items::{browse_target, is_explicit, item, picture, subscription};
use crate::json::{list, string, text_at};
use crate::page::{continuation, section_list, shelf};

/// The widest picture asked for behind an artist's name.
const HERO_WIDTH: u64 = 1400;
const COVER_WIDTH: u64 = 480;

pub(crate) fn album(answer: &Value) -> Option<Entity> {
    let header = header(two_column_header(answer)?)?;
    let sections = two_column_sections(answer);
    let blocks = sections.map_or(&[][..], |sections| list(sections, "/contents"));
    let tracks = blocks
        .iter()
        .find_map(|block| block.get("musicShelfRenderer"))
        .map_or_default(|rows| songs(list(rows, "/contents")));
    Some(Entity::Album {
        header: Box::new(header),
        tracks,
        shelves: blocks
            .iter()
            .filter(|block| block.get("musicShelfRenderer").is_none())
            .filter_map(shelf)
            .collect(),
    })
}

pub(crate) fn artist(answer: &Value) -> Option<Entity> {
    let head = answer
        .pointer("/header/musicImmersiveHeaderRenderer")
        .or_else(|| answer.pointer("/header/musicVisualHeaderRenderer"))?;
    let blocks = list(section_list(answer)?, "/contents");
    let about = blocks
        .iter()
        .find_map(|block| block.get("musicDescriptionShelfRenderer"));
    let button = |path: &str| head.pointer(path).and_then(watch);
    Some(Entity::Artist {
        artist: Box::new(ArtistPage {
            name: text_at(head, "/title")?,
            thumbnail: head
                .get("thumbnail")
                .and_then(|container| picture(container, HERO_WIDTH)),
            subscribers: text_at(
                head,
                "/subscriptionButton/subscribeButtonRenderer/longSubscriberCountText",
            ),
            subscription: head
                .pointer("/subscriptionButton/subscribeButtonRenderer")
                .and_then(subscription),
            shuffle: button("/playButton/buttonRenderer/navigationEndpoint"),
            radio: button("/startRadioButton/buttonRenderer/navigationEndpoint"),
            shelves: blocks.iter().filter_map(shelf).collect(),
            description: about
                .and_then(|about| text_at(about, "/description"))
                .or_else(|| text_at(head, "/description")),
            views: about.and_then(|about| text_at(about, "/subheader")),
        }),
    })
}

/// Both the two-column page and the plain list behind "Show all" are playlists.
pub(crate) fn playlist(answer: &Value) -> Option<Entity> {
    let (head, sections, related) = if let Some(renderer) = two_column_header(answer) {
        let sections = two_column_sections(answer);
        let mut head = header(renderer)?;
        if is_own(answer) {
            head.bookmark = None;
        }
        (
            head,
            sections.map_or(&[][..], |sections| list(sections, "/contents")),
            sections.and_then(continuation),
        )
    } else {
        let title = text_at(answer, "/header/musicHeaderRenderer/title")?;
        let sections = section_list(answer)?;
        (bare_header(title), list(sections, "/contents"), None)
    };
    let rows = blocks_shelf(sections, "musicPlaylistShelfRenderer");
    Some(Entity::Playlist {
        header: Box::new(head),
        tracks: rows.map_or_else(Vec::new, |rows| songs(list(rows, "/contents"))),
        continuation: rows.and_then(continuation),
        related,
        owned: is_own(answer),
        privacy: privacy(answer),
    })
}

pub(crate) fn podcast(answer: &Value) -> Option<Entity> {
    let renderer = two_column_header(answer)?;
    let mut head = header(renderer)?;
    // The show is named by its author, who links to a channel when they have one.
    if let Some(name) = text_at(renderer, "/straplineTextOne") {
        let page = renderer
            .pointer("/straplineTextOne/runs/0/navigationEndpoint/browseEndpoint")
            .and_then(browse_target)
            .filter(|page| page.browse_id.as_str().starts_with("UC"));
        head.owners = vec![Owner { name, page }];
    }
    let rows = two_column_sections(answer)
        .and_then(|sections| blocks_shelf(list(sections, "/contents"), "musicShelfRenderer"));
    Some(Entity::Podcast {
        header: Box::new(head),
        episodes: rows.map_or_else(Vec::new, |rows| episodes(list(rows, "/contents"))),
        continuation: rows.and_then(continuation),
    })
}

/// The next rows of a playlist.
pub(crate) fn more_tracks(answer: &Value) -> Option<ListPart> {
    let (rows, next) = appended(answer)?;
    Some(ListPart {
        items: songs(rows),
        continuation: next,
    })
}

/// The rows a long list of the playlist kind goes on with, and what asks for more.
pub(crate) fn appended(answer: &Value) -> Option<(&[Value], Option<Token>)> {
    let rows = list(answer, "/onResponseReceivedActions")
        .iter()
        .find_map(|action| {
            action
                .pointer("/appendContinuationItemsAction/continuationItems")?
                .as_array()
        })?;
    let next = rows
        .last()
        .and_then(|row| {
            string(
                row,
                "/continuationItemRenderer/continuationEndpoint/continuationCommand/token",
            )
        })
        .and_then(|token| token.parse::<Token>().ok());
    Some((rows, next))
}

/// The next rows of a podcast show.
pub(crate) fn more_episodes(answer: &Value) -> Option<ListPart> {
    let rows = answer.pointer("/continuationContents/musicShelfContinuation")?;
    Some(ListPart {
        items: episodes(list(rows, "/contents")),
        continuation: continuation(rows),
    })
}

fn songs(rows: &[Value]) -> Vec<Item> {
    rows.iter()
        .filter_map(|row| item(row).filter(|item| matches!(item.target, Target::Song { .. })))
        .collect()
}

pub(crate) fn episodes(rows: &[Value]) -> Vec<Item> {
    rows.iter()
        .filter_map(|row| item(row).filter(|item| matches!(item.target, Target::Episode { .. })))
        .collect()
}

fn blocks_shelf<'a>(blocks: &'a [Value], renderer: &str) -> Option<&'a Value> {
    blocks.iter().find_map(|block| block.get(renderer))
}

/// The first entry of the left column, which holds the header.
fn first_entry(answer: &Value) -> Option<&Value> {
    answer.pointer(
        "/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0",
    )
}

/// Whether the page is of a playlist the account can edit.
fn is_own(answer: &Value) -> bool {
    first_entry(answer).is_some_and(|first| {
        first
            .get("musicEditablePlaylistDetailHeaderRenderer")
            .is_some()
    })
}

/// Who can see one's own playlist, as its editing form has it chosen.
fn privacy(answer: &Value) -> Option<Privacy> {
    let chosen = string(
        first_entry(answer)?,
        "/musicEditablePlaylistDetailHeaderRenderer/editHeader/musicPlaylistEditHeaderRenderer/privacy",
    )?;
    match chosen {
        "PUBLIC" => Some(Privacy::Public),
        "UNLISTED" => Some(Privacy::Unlisted),
        "PRIVATE" => Some(Privacy::Private),
        _ => None,
    }
}

fn two_column_header(answer: &Value) -> Option<&Value> {
    let first = first_entry(answer)?;
    // One's own playlist wraps the header in one that can be edited.
    first.get("musicResponsiveHeaderRenderer").or_else(|| {
        first.pointer(
            "/musicEditablePlaylistDetailHeaderRenderer/header/musicResponsiveHeaderRenderer",
        )
    })
}

pub(crate) fn two_column_sections(answer: &Value) -> Option<&Value> {
    answer.pointer("/contents/twoColumnBrowseResultsRenderer/secondaryContents/sectionListRenderer")
}

fn bare_header(title: String) -> Header {
    Header {
        title,
        subtitle: None,
        details: None,
        description: None,
        thumbnail: None,
        owners: Vec::new(),
        explicit: false,
        play: None,
        shuffle: None,
        radio: None,
        bookmark: None,
    }
}

/// The bookmark button of a header. A guest's button names no list, so what the page plays
/// stands for it.
fn bookmark(renderer: &Value, play: Option<&Watch>) -> Option<Bookmark> {
    let buttons = list(renderer, "/buttons");
    let button = buttons
        .iter()
        .filter_map(|button| button.get("toggleButtonRenderer"))
        .find(|button| string(button, "/defaultIcon/iconType") == Some("BOOKMARK_BORDER"))?;
    let in_menu = || {
        buttons
            .iter()
            .flat_map(|button| list(button, "/menuRenderer/items"))
            .find_map(|entry| {
                string(
                    entry,
                    "/toggleMenuServiceItemRenderer/toggledServiceEndpoint/likeEndpoint/target/playlistId",
                )
            })
    };
    let playlist_id: PlaylistId = string(
        button,
        "/defaultServiceEndpoint/likeEndpoint/target/playlistId",
    )
    .or_else(in_menu)
    .and_then(|id| id.parse().ok())
    .or_else(|| play.and_then(|play| play.playlist_id.clone()))?;
    // The liked songs are every account's: there is nothing to keep or give up.
    (playlist_id.as_str() != "LM").then(|| Bookmark {
        playlist_id,
        saved: button.get("isToggled").and_then(Value::as_bool) == Some(true),
    })
}

fn header(renderer: &Value) -> Option<Header> {
    let buttons = list(renderer, "/buttons");
    let menu_target = |icon: &str| {
        buttons
            .iter()
            .flat_map(|button| list(button, "/menuRenderer/items"))
            .filter_map(|entry| entry.get("menuNavigationItemRenderer"))
            .find(|entry| string(entry, "/icon/iconType") == Some(icon))
            .and_then(|entry| entry.get("navigationEndpoint"))
            .and_then(watch)
    };
    let play = buttons.iter().find_map(|button| {
        button
            .pointer("/musicPlayButtonRenderer/playNavigationEndpoint")
            .and_then(watch)
    });
    Some(Header {
        bookmark: bookmark(renderer, play.as_ref()),
        subtitle: text_at(renderer, "/subtitle"),
        details: text_at(renderer, "/secondSubtitle"),
        description: text_at(
            renderer,
            "/description/musicDescriptionShelfRenderer/description",
        ),
        thumbnail: renderer
            .get("thumbnail")
            .and_then(|container| picture(container, COVER_WIDTH)),
        owners: owners(renderer),
        explicit: is_explicit(renderer),
        play,
        shuffle: menu_target("MUSIC_SHUFFLE"),
        radio: menu_target("MIX"),
        ..bare_header(text_at(renderer, "/title")?)
    })
}

/// The artists over the title, or whose playlist it is.
fn owners(renderer: &Value) -> Vec<Owner> {
    let artists: Vec<Owner> = list(renderer, "/straplineTextOne/runs")
        .iter()
        .filter_map(|run| {
            let page = run
                .pointer("/navigationEndpoint/browseEndpoint")
                .and_then(browse_target)?;
            page.browse_id.as_str().starts_with("UC").then(|| Owner {
                name: string(run, "/text").unwrap_or_default().to_owned(),
                page: Some(page),
            })
        })
        .collect();
    if !artists.is_empty() {
        return artists;
    }
    let Some(avatars) = renderer.pointer("/facepile/avatarStackViewModel") else {
        return Vec::new();
    };
    let page: Option<BrowseTarget> = avatars
        .pointer("/rendererContext/commandContext/onTap/innertubeCommand/browseEndpoint")
        .and_then(browse_target);
    string(avatars, "/text/content")
        .map(|name| Owner {
            name: name.to_owned(),
            page,
        })
        .into_iter()
        .collect()
}

/// What an endpoint of a play button starts.
fn watch(endpoint: &Value) -> Option<Watch> {
    let watch = endpoint
        .get("watchEndpoint")
        .or_else(|| endpoint.get("watchPlaylistEndpoint"))?;
    let video_id = string(watch, "/videoId").and_then(|id| id.parse().ok());
    let playlist_id = string(watch, "/playlistId").and_then(|id| id.parse().ok());
    (video_id.is_some() || playlist_id.is_some()).then(|| Watch {
        video_id,
        playlist_id,
        params: string(watch, "/params").and_then(|params| params.parse().ok()),
    })
}
