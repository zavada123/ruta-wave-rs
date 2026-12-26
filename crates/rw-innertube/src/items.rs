//! Cards and rows.

use rw_domain::catalog::{BrowseTarget, Credit, Item, Rank, Target, Trend};
use rw_domain::{BrowseId, PlaylistId, VideoId};
use serde_json::Value;
use url::Url;

use crate::json::{list, string, text, text_at};

/// Where a play button sits on a card and on a row.
const CARD_PLAY: &str = "/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint";
const ROW_PLAY: &str = "/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint";

/// Cover sizes at least this wide look sharp on cards at high pixel density.
const SHARP_WIDTH: u64 = 320;

/// Any card or row the app knows how to show.
pub(crate) fn item(block: &Value) -> Option<Item> {
    if let Some(card) = block.get("musicTwoRowItemRenderer") {
        two_row(card)
    } else if let Some(row) = block.get("musicResponsiveListItemRenderer") {
        list_row(row)
    } else if let Some(button) = block.get("musicNavigationButtonRenderer") {
        link(button)
    } else {
        block
            .get("musicMultiRowListItemRenderer")
            .and_then(multi_row)
    }
}

/// The best match of a search, shown as a large card.
pub(crate) fn top_card(card: &Value) -> Option<Item> {
    let target = card.get("onTap").and_then(destination)?;
    let title = text_at(card, "/title")?;
    let (artists, album) = credits(list(card, "/subtitle/runs"));
    Some(Item {
        subtitle: text_at(card, "/subtitle"),
        artists,
        album,
        thumbnail: card.get("thumbnail").and_then(thumbnail),
        ..bare(target, title, card)
    })
}

/// The artists and the album the runs of a subtitle link to.
fn credits<'a>(runs: impl IntoIterator<Item = &'a Value>) -> (Vec<Credit>, Option<Credit>) {
    let mut artists = Vec::new();
    let mut album = None;
    for run in runs {
        let Some(browse) = run.pointer("/navigationEndpoint/browseEndpoint") else {
            continue;
        };
        let (Some(name), Some(page)) = (string(run, "/text"), browse_target(browse)) else {
            continue;
        };
        let credit = Credit {
            name: name.to_owned(),
            page,
        };
        match page_type(browse) {
            Some("MUSIC_PAGE_TYPE_ARTIST") => artists.push(credit),
            // The uploader of a video or an episode opens like an artist.
            Some("MUSIC_PAGE_TYPE_USER_CHANNEL")
                if credit.page.browse_id.as_str().starts_with("UC") =>
            {
                artists.push(credit);
            }
            Some("MUSIC_PAGE_TYPE_ALBUM") => album = album.or(Some(credit)),
            _ => {}
        }
    }
    (artists, album)
}

fn page_type(browse: &Value) -> Option<&str> {
    string(
        browse,
        "/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType",
    )
}

fn bare(target: Target, title: String, renderer: &Value) -> Item {
    Item {
        target,
        title,
        subtitle: None,
        artists: Vec::new(),
        album: None,
        thumbnail: None,
        explicit: is_explicit(renderer),
        duration: None,
        rank: rank(renderer),
        stripe: None,
    }
}

fn two_row(card: &Value) -> Option<Item> {
    let endpoint = card
        .get("navigationEndpoint")
        .or_else(|| card.pointer("/title/runs/0/navigationEndpoint"))?;
    let played = card.pointer(CARD_PLAY).and_then(playlist_of);
    let target = with_playlist(destination(endpoint)?, played);
    let title = text_at(card, "/title")?;
    let (artists, album) = credits(list(card, "/subtitle/runs"));
    Some(Item {
        subtitle: text_at(card, "/subtitle"),
        artists,
        album,
        thumbnail: card.get("thumbnailRenderer").and_then(thumbnail),
        ..bare(target, title, card)
    })
}

fn list_row(row: &Value) -> Option<Item> {
    let columns: Vec<&Value> = list(row, "/flexColumns")
        .iter()
        .filter_map(|column| column.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .collect();
    let first = columns.first()?;
    // Only the row's own endpoints decide its kind: its menu links to unrelated pages.
    let own = row
        .get("navigationEndpoint")
        .or_else(|| first.pointer("/runs/0/navigationEndpoint"))
        .or_else(|| row.pointer(ROW_PLAY));
    let target = match own {
        Some(endpoint) => destination(endpoint)?,
        None => Target::Song {
            video_id: string(row, "/playlistItemData/videoId")?.parse().ok()?,
            playlist_id: None,
            video: false,
        },
    };
    let title = text(first)?;
    let details = columns.get(1..).unwrap_or_default();
    let subtitle = details
        .iter()
        .filter_map(|column| text(column))
        .collect::<Vec<_>>()
        .join(" • ");
    let fixed = list(row, "/fixedColumns").iter().flat_map(|column| {
        list(
            column,
            "/musicResponsiveListItemFixedColumnRenderer/text/runs",
        )
    });
    let duration = details
        .iter()
        .flat_map(|column| list(column, "/runs"))
        .chain(fixed)
        .filter_map(|run| string(run, "/text"))
        .rfind(|words| is_duration(words))
        .map(str::to_owned);
    let (artists, album) = credits(details.iter().flat_map(|column| list(column, "/runs")));
    Some(Item {
        subtitle: (!subtitle.is_empty()).then_some(subtitle),
        artists,
        album,
        thumbnail: row.get("thumbnail").and_then(thumbnail),
        duration,
        ..bare(target, title, row)
    })
}

/// A show-page episode row: the whole row plays.
fn multi_row(row: &Value) -> Option<Item> {
    let endpoint = row
        .get("onTap")
        .or_else(|| row.pointer("/title/runs/0/navigationEndpoint"))?;
    let title = text_at(row, "/title")?;
    Some(Item {
        subtitle: text_at(row, "/subtitle"),
        thumbnail: row.get("thumbnail").and_then(thumbnail),
        ..bare(destination(endpoint)?, title, row)
    })
}

fn link(button: &Value) -> Option<Item> {
    let page = button
        .pointer("/clickCommand/browseEndpoint")
        .and_then(browse_target)?;
    let title = text_at(button, "/buttonText")?;
    Some(Item {
        stripe: button
            .pointer("/solid/leftStripeColor")
            .and_then(Value::as_u64)
            .and_then(|colour| u32::try_from(colour).ok()),
        ..bare(Target::Link { page }, title, button)
    })
}

pub(crate) fn browse_target(endpoint: &Value) -> Option<BrowseTarget> {
    let browse_id: BrowseId = string(endpoint, "/browseId")?.parse().ok()?;
    let params = match string(endpoint, "/params") {
        Some(params) => Some(params.parse().ok()?),
        None => None,
    };
    Some(BrowseTarget { browse_id, params })
}

/// What an endpoint leads to, if it is something the app shows.
fn destination(endpoint: &Value) -> Option<Target> {
    if let Some(browse) = endpoint.get("browseEndpoint") {
        return browse_destination(browse);
    }
    if let Some(watch) = endpoint.get("watchEndpoint") {
        return watch_destination(watch);
    }
    let playlist: PlaylistId = string(endpoint, "/watchPlaylistEndpoint/playlistId")?
        .parse()
        .ok()?;
    let page_id = match playlist.as_str() {
        id if id.starts_with("VL") => id.to_owned(),
        id => format!("VL{id}"),
    };
    Some(Target::Playlist {
        page: BrowseTarget {
            browse_id: page_id.parse().ok()?,
            params: None,
        },
        playlist_id: Some(playlist),
    })
}

fn browse_destination(browse: &Value) -> Option<Target> {
    let page = browse_target(browse)?;
    match page_type(browse)? {
        "MUSIC_PAGE_TYPE_ALBUM" => Some(Target::Album {
            page,
            playlist_id: None,
        }),
        "MUSIC_PAGE_TYPE_ARTIST" => Some(Target::Artist { page }),
        // A library artist opens the public artist page.
        "MUSIC_PAGE_TYPE_LIBRARY_ARTIST" => {
            let channel = page.browse_id.as_str().strip_prefix("MPLA")?;
            Some(Target::Artist {
                page: BrowseTarget {
                    browse_id: channel.parse().ok()?,
                    params: None,
                },
            })
        }
        "MUSIC_PAGE_TYPE_PLAYLIST" => Some(Target::Playlist {
            page,
            playlist_id: None,
        }),
        "MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE" => Some(Target::Podcast { page }),
        "MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE" => {
            let video_id = page.browse_id.as_str().strip_prefix("MPED")?.parse().ok()?;
            Some(Target::Episode { video_id })
        }
        // Profiles of private people have no page here, as in the original.
        _ => None,
    }
}

fn watch_destination(watch: &Value) -> Option<Target> {
    let video_id: VideoId = string(watch, "/videoId")?.parse().ok()?;
    let playlist_id = string(watch, "/playlistId").and_then(|id| id.parse().ok());
    let kind = string(
        watch,
        "/watchEndpointMusicSupportedConfigs/watchEndpointMusicConfig/musicVideoType",
    );
    match kind {
        None | Some("MUSIC_VIDEO_TYPE_ATV" | "MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC") => {
            Some(Target::Song {
                video_id,
                playlist_id,
                video: false,
            })
        }
        Some("MUSIC_VIDEO_TYPE_OMV" | "MUSIC_VIDEO_TYPE_UGC") => Some(Target::Song {
            video_id,
            playlist_id,
            video: true,
        }),
        Some("MUSIC_VIDEO_TYPE_PODCAST_EPISODE") => Some(Target::Episode { video_id }),
        Some(_) => None,
    }
}

fn playlist_of(endpoint: &Value) -> Option<PlaylistId> {
    string(endpoint, "/watchPlaylistEndpoint/playlistId")
        .or_else(|| string(endpoint, "/watchEndpoint/playlistId"))
        .and_then(|id| id.parse().ok())
}

/// Gives an album or a playlist what its play button plays.
fn with_playlist(target: Target, played: Option<PlaylistId>) -> Target {
    match target {
        Target::Album { page, playlist_id } => Target::Album {
            page,
            playlist_id: played.or(playlist_id),
        },
        Target::Playlist { page, playlist_id } => Target::Playlist {
            page,
            playlist_id: played.or(playlist_id),
        },
        other => other,
    }
}

/// A cover, only from Google's image hosts.
fn thumbnail(container: &Value) -> Option<String> {
    let sizes = [
        "/musicThumbnailRenderer/thumbnail/thumbnails",
        "/croppedSquareThumbnailRenderer/thumbnail/thumbnails",
    ]
    .iter()
    .map(|path| list(container, path))
    .find(|sizes| !sizes.is_empty())?;
    let chosen = sizes
        .iter()
        .find(|size| size.get("width").and_then(Value::as_u64) >= Some(SHARP_WIDTH))
        .or_else(|| sizes.last())?;
    image_url(string(chosen, "/url")?)
}

/// The address of a picture the content policy of the app lets through.
pub(crate) fn image_url(address: &str) -> Option<String> {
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

fn is_explicit(renderer: &Value) -> bool {
    ["/badges", "/subtitleBadges"].iter().any(|path| {
        list(renderer, path).iter().any(|badge| {
            string(badge, "/musicInlineBadgeRenderer/icon/iconType") == Some("MUSIC_EXPLICIT_BADGE")
        })
    })
}

fn rank(renderer: &Value) -> Option<Rank> {
    let column = renderer.pointer("/customIndexColumn/musicCustomIndexColumnRenderer")?;
    let position = text_at(column, "/text")?.parse().ok()?;
    let trend = match string(column, "/icon/iconType") {
        Some("ARROW_DROP_UP") => Some(Trend::Up),
        Some("ARROW_DROP_DOWN") => Some(Trend::Down),
        Some("ARROW_CHART_NEUTRAL") => Some(Trend::Same),
        _ => None,
    };
    Some(Rank { position, trend })
}

/// "4:48" or "1:02:03".
fn is_duration(words: &str) -> bool {
    let mut parts = words.split(':');
    let digits = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    let first = parts
        .next()
        .is_some_and(|part| part.len() <= 4 && digits(part));
    let rest: Vec<&str> = parts.collect();
    first
        && (1..=2).contains(&rest.len())
        && rest.iter().all(|part| part.len() == 2 && digits(part))
}
