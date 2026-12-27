//! Cards and rows.

use rw_domain::artwork::image_url;
use rw_domain::catalog::{BrowseTarget, Credit, Item, Rank, Rating, Subscription, Target, Trend};
use rw_domain::{BrowseId, PlaylistId, VideoId};
use serde_json::Value;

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

/// A channel the account subscribes to. Only the list of them has these: anywhere else a
/// person's profile leads nowhere.
pub(crate) fn channel(block: &Value) -> Option<Item> {
    let row = block.get("musicResponsiveListItemRenderer")?;
    let browse = row.pointer("/navigationEndpoint/browseEndpoint")?;
    if page_type(browse) != Some("MUSIC_PAGE_TYPE_USER_CHANNEL") {
        return None;
    }
    let page = browse_target(browse).filter(|page| page.browse_id.as_str().starts_with("UC"))?;
    let mut columns = list(row, "/flexColumns")
        .iter()
        .filter_map(|column| column.pointer("/musicResponsiveListItemFlexColumnRenderer/text"));
    let title = text(columns.next()?)?;
    let subtitle = columns.filter_map(text).collect::<Vec<_>>().join(" • ");
    Some(Item {
        subtitle: (!subtitle.is_empty()).then_some(subtitle),
        thumbnail: row.get("thumbnail").and_then(thumbnail),
        ..bare(Target::Artist { page }, title, row)
    })
}

/// Whether the account follows a channel, as its subscribe button says.
pub(crate) fn subscription(button: &Value) -> Option<Subscription> {
    Some(Subscription {
        channel_id: string(button, "/channelId")?.parse().ok()?,
        subscribed: button.get("subscribed")?.as_bool()?,
    })
}

/// The subscribe button of the best match, which only an artist has.
pub(crate) fn top_subscription(card: &Value) -> Option<Subscription> {
    list(card, "/buttons")
        .iter()
        .find_map(|button| button.get("subscribeButtonRenderer"))
        .and_then(subscription)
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
        available: string(renderer, "/musicItemRendererDisplayPolicy")
            != Some("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT"),
        description: None,
        played: None,
        set_video_id: None,
        rating: None,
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
    let index = row
        .get("index")
        .and_then(text)
        .and_then(|number| number.parse().ok());
    let base = bare(target, title, row);
    Some(Item {
        subtitle: (!subtitle.is_empty()).then_some(subtitle),
        artists,
        album,
        thumbnail: row.get("thumbnail").and_then(thumbnail),
        duration,
        // An album numbers its tracks; a chart ranks them.
        rank: base.rank.or(index.map(|position| Rank {
            position,
            trend: None,
        })),
        set_video_id: string(row, "/playlistItemData/playlistSetVideoId")
            .and_then(|place| place.parse().ok()),
        rating: row_rating(row),
        ..base
    })
}

/// What the like button in a row's menu shows.
fn row_rating(row: &Value) -> Option<Rating> {
    list(row, "/menu/menuRenderer/topLevelButtons")
        .iter()
        .find_map(|button| string(button, "/likeButtonRenderer/likeStatus"))
        .and_then(rating_of)
}

/// The site's name for a rating.
pub(crate) fn rating_of(status: &str) -> Option<Rating> {
    match status {
        "LIKE" => Some(Rating::Like),
        "DISLIKE" => Some(Rating::Dislike),
        "INDIFFERENT" => Some(Rating::Indifferent),
        _ => None,
    }
}

/// A show-page episode row: the whole row plays.
fn multi_row(row: &Value) -> Option<Item> {
    let endpoint = row
        .get("onTap")
        .or_else(|| row.pointer("/title/runs/0/navigationEndpoint"))?;
    let title = text_at(row, "/title")?;
    let progress = row.pointer("/playbackProgress/musicPlaybackProgressRenderer");
    Some(Item {
        subtitle: text_at(row, "/subtitle"),
        thumbnail: row.get("thumbnail").and_then(thumbnail),
        description: text_at(row, "/description"),
        duration: progress
            .and_then(|progress| text_at(progress, "/durationText"))
            .map(|words| words.trim_matches([' ', '•']).to_owned())
            .filter(|words| !words.is_empty()),
        played: progress
            .and_then(|progress| progress.get("playbackProgressPercentage"))
            .and_then(Value::as_u64)
            .map(|percent| u8::try_from(percent.min(100)).unwrap_or(100)),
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
    picture(container, SHARP_WIDTH)
}

/// The first size of a picture at least `width` wide, or the largest there is.
pub(crate) fn picture(container: &Value, width: u64) -> Option<String> {
    let sizes = [
        "/musicThumbnailRenderer/thumbnail/thumbnails",
        "/croppedSquareThumbnailRenderer/thumbnail/thumbnails",
    ]
    .iter()
    .map(|path| list(container, path))
    .find(|sizes| !sizes.is_empty())?;
    let chosen = sizes
        .iter()
        .find(|size| size.get("width").and_then(Value::as_u64) >= Some(width))
        .or_else(|| sizes.last())?;
    image_url(string(chosen, "/url")?)
}

pub(crate) fn is_explicit(renderer: &Value) -> bool {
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
