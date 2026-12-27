//! Links that ask the app to open something: `rutawave://…` and the music site's own
//! addresses. They come from anywhere, so what is not a known page with a sound id is
//! nothing.

use serde::Serialize;
use specta::Type;
use url::Url;

use crate::catalog::{BrowseTarget, EntityKind, Query};
use crate::id::{BrowseId, PlaylistId, VideoId};

const WEB_HOST: &str = "music.youtube.com";
/// Longer text is no link anyone made.
const MAX_LINK_LEN: usize = 4096;
/// The length of the id of a video on the site.
const VIDEO_ID_LEN: usize = 11;
const NEW_RELEASES: &str = "FEmusic_new_releases";
const CHARTS: &str = "FEmusic_charts";
const MOODS: &str = "FEmusic_moods_and_genres";
/// Pages that the Podcasts section of the app shows.
const PODCAST_PAGES: [&str; 3] = [
    "VLSE",
    "FEmusic_library_non_music_audio_list",
    "FEmusic_library_non_music_audio_channels_list",
];

/// A section of the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LinkSection {
    /// Home.
    Home,
    /// Explore.
    Explore,
    /// The library.
    Library,
    /// Podcasts.
    Podcasts,
}

/// What a link asks for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MusicLink {
    /// A section of the app.
    Section {
        /// Which one.
        section: LinkSection,
    },
    /// What was listened to.
    History,
    /// A page of the catalogue.
    Page {
        /// Which page.
        browse_id: BrowseId,
    },
    /// What a search finds.
    Search {
        /// The words.
        query: Query,
    },
    /// A track, to be played.
    Track {
        /// The track.
        video_id: VideoId,
        /// The list it is played from.
        playlist_id: Option<PlaylistId>,
    },
    /// A podcast episode, to be played.
    Episode {
        /// The track.
        video_id: VideoId,
    },
    /// A mix, which has no page of its own and plays at once.
    Mix {
        /// The mix.
        playlist_id: PlaylistId,
    },
    /// Something only the site shows.
    Browser {
        /// Its address.
        url: String,
    },
}

fn section(section: LinkSection) -> MusicLink {
    MusicLink::Section { section }
}

fn page(id: &str) -> Option<MusicLink> {
    let browse_id = id.parse().ok()?;
    Some(MusicLink::Page { browse_id })
}

fn video(id: &str) -> Option<VideoId> {
    (id.len() == VIDEO_ID_LEN)
        .then(|| id.parse().ok())
        .flatten()
}

/// Characters that are not seen and can disguise what is searched for: the Unicode
/// category `Cf`.
fn is_format(character: char) -> bool {
    matches!(character,
        '\u{ad}' | '\u{600}'..='\u{605}' | '\u{61c}' | '\u{6dd}' | '\u{70f}'
        | '\u{890}'..='\u{891}' | '\u{8e2}' | '\u{180e}' | '\u{200b}'..='\u{200f}'
        | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206f}'
        | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{110bd}' | '\u{110cd}'
        | '\u{13430}'..='\u{1343f}' | '\u{1bca0}'..='\u{1bca3}'
        | '\u{1d173}'..='\u{1d17a}' | '\u{e0001}' | '\u{e0020}'..='\u{e007f}')
}

fn search(text: &str) -> Option<MusicLink> {
    let seen: String = text
        .chars()
        .filter(|&character| !character.is_control() && !is_format(character))
        .collect();
    let query = Query::try_from(seen.trim().to_owned()).ok()?;
    Some(MusicLink::Search { query })
}

fn watch(video_id: Option<&str>, list: Option<&str>) -> Option<MusicLink> {
    let video_id = video_id?.parse().ok()?;
    let playlist_id = match list {
        Some(list) => Some(list.parse().ok()?),
        None => None,
    };
    Some(MusicLink::Track {
        video_id,
        playlist_id,
    })
}

fn playlist(list: Option<&str>) -> Option<MusicLink> {
    let playlist_id: PlaylistId = list?.parse().ok()?;
    let browse_id = format!("VL{playlist_id}");
    if PODCAST_PAGES.contains(&browse_id.as_str()) {
        Some(section(LinkSection::Podcasts))
    } else if playlist_id.as_str().starts_with("RD") {
        Some(MusicLink::Mix { playlist_id })
    } else {
        page(&browse_id)
    }
}

fn browse(id: &str) -> Option<MusicLink> {
    // The id of an episode's page holds the id of its video.
    if let Some(episode) = id.strip_prefix("MPED") {
        return video(episode).map(|video_id| MusicLink::Episode { video_id });
    }
    if PODCAST_PAGES.contains(&id) {
        return Some(section(LinkSection::Podcasts));
    }
    let target = BrowseTarget {
        browse_id: id.parse().ok()?,
        params: None,
    };
    let known = EntityKind::of(&target).is_some() || [NEW_RELEASES, CHARTS, MOODS].contains(&id);
    known.then_some(MusicLink::Page {
        browse_id: target.browse_id,
    })
}

/// A show, the id of its playlist or an episode's video; anything else is for the browser.
fn podcast(id: &str) -> Option<MusicLink> {
    let id: BrowseId = id.parse().ok()?;
    let id = id.as_str();
    let found = if id.starts_with("MPSP") {
        page(id)
    } else if id.starts_with("PL") {
        page(&format!("MPSP{id}"))
    } else {
        video(id).map(|video_id| MusicLink::Episode { video_id })
    };
    Some(found.unwrap_or_else(|| MusicLink::Browser {
        url: format!("https://{WEB_HOST}/podcast/{id}"),
    }))
}

impl MusicLink {
    /// What `address` asks for; `None` for anything else.
    #[must_use]
    pub fn parse(address: &str) -> Option<Self> {
        if address.len() > MAX_LINK_LEN {
            return None;
        }
        let url = Url::parse(address).ok()?;
        if !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
            return None;
        }
        let mut segments: Vec<&str> = url
            .path()
            .split('/')
            .filter(|part| !part.is_empty())
            .collect();
        match url.scheme() {
            "https" if url.host_str() == Some(WEB_HOST) => {}
            // Here what stands for the host is the first word of the path.
            "rutawave" => {
                if let Some(first) = url.host_str().filter(|host| !host.is_empty()) {
                    segments.insert(0, first);
                }
            }
            _ => return None,
        }
        // The first of the parameters of a name counts.
        let value = |name: &str| {
            url.query_pairs()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value)
        };
        match *segments.as_slice() {
            [] => Some(section(LinkSection::Home)),
            ["explore"] => Some(section(LinkSection::Explore)),
            ["library"] => Some(section(LinkSection::Library)),
            ["history"] => Some(Self::History),
            ["new_releases"] => page(NEW_RELEASES),
            ["charts"] => page(CHARTS),
            ["moods_and_genres"] => page(MOODS),
            ["watch"] => watch(value("v").as_deref(), value("list").as_deref()),
            ["playlist"] => playlist(value("list").as_deref()),
            ["search"] => search(&value("q")?),
            ["browse", id] => browse(id),
            ["channel", id] => page(id).filter(|_| id.starts_with("UC")),
            ["podcast", id] => podcast(id),
            _ => None,
        }
    }

    /// What the Internet shortcut with this text, a `.url` file, asks for.
    #[must_use]
    pub fn from_shortcut(text: &str) -> Option<Self> {
        let mut inside = false;
        for line in text.trim_start_matches('\u{feff}').lines().map(str::trim) {
            if line.starts_with('[') {
                inside = line.eq_ignore_ascii_case("[InternetShortcut]");
            } else if inside
                && let Some((key, address)) = line.split_once('=')
                && key.trim().eq_ignore_ascii_case("URL")
            {
                return Self::parse(address.trim());
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::{LinkSection, MusicLink};

    fn page(id: &str) -> MusicLink {
        MusicLink::Page {
            browse_id: id.parse().expect("a sound id"),
        }
    }

    fn section(section: LinkSection) -> MusicLink {
        MusicLink::Section { section }
    }

    fn track(video: &str, list: Option<&str>) -> MusicLink {
        MusicLink::Track {
            video_id: video.parse().expect("a sound id"),
            playlist_id: list.map(|list| list.parse().expect("a sound id")),
        }
    }

    fn episode(video: &str) -> MusicLink {
        MusicLink::Episode {
            video_id: video.parse().expect("a sound id"),
        }
    }

    fn search(words: &str) -> MusicLink {
        MusicLink::Search {
            query: words.to_owned().try_into().expect("a sound query"),
        }
    }

    #[test]
    fn opens_the_links_of_the_original() {
        let long_show = format!("PL{}", "a".repeat(58));
        let too_long_show = format!("PL{}", "a".repeat(60));
        for (address, expected) in [
            ("rutawave://", section(LinkSection::Home)),
            ("rutawave://explore", section(LinkSection::Explore)),
            (
                "https://music.youtube.com/library",
                section(LinkSection::Library),
            ),
            ("https://MUSIC.youtube.com/", section(LinkSection::Home)),
            ("rutawave://history", MusicLink::History),
            ("rutawave://charts", page("FEmusic_charts")),
            (
                "https://music.youtube.com/new_releases",
                page("FEmusic_new_releases"),
            ),
            (
                "rutawave://moods_and_genres",
                page("FEmusic_moods_and_genres"),
            ),
            ("rutawave://watch?v=abc_-1", track("abc_-1", None)),
            (
                "https://music.youtube.com/watch?v=abc&list=PL1&si=x",
                track("abc", Some("PL1")),
            ),
            (
                "https://music.youtube.com/playlist?list=RDCLAK5uy",
                MusicLink::Mix {
                    playlist_id: "RDCLAK5uy".parse().expect("a sound id"),
                },
            ),
            (
                "https://music.youtube.com/playlist?list=OLAK5uy_x",
                page("VLOLAK5uy_x"),
            ),
            ("rutawave://playlist?list=PL1", page("VLPL1")),
            (
                "https://music.youtube.com/browse/MPREb_abc",
                page("MPREb_abc"),
            ),
            ("https://music.youtube.com/browse/UCabc", page("UCabc")),
            ("rutawave://channel/UCabc", page("UCabc")),
            ("rutawave://search?q=%20daft%20punk%0A", search("daft punk")),
            ("rutawave://search?q=daft+punk", search("daft punk")),
            (
                "https://music.youtube.com/podcast/PCx",
                MusicLink::Browser {
                    url: "https://music.youtube.com/podcast/PCx".to_owned(),
                },
            ),
            ("https://music.youtube.com/browse/MPSPabc", page("MPSPabc")),
            (
                "https://music.youtube.com/browse/MPED12345678901",
                episode("12345678901"),
            ),
            ("https://music.youtube.com/podcast/MPSPabc", page("MPSPabc")),
            ("https://music.youtube.com/podcast/PLabc", page("MPSPPLabc")),
            (
                &format!("https://music.youtube.com/podcast/{long_show}"),
                page(&format!("MPSP{long_show}")),
            ),
            (
                &format!("https://music.youtube.com/podcast/{too_long_show}"),
                MusicLink::Browser {
                    url: format!("https://music.youtube.com/podcast/{too_long_show}"),
                },
            ),
            (
                "https://music.youtube.com/browse/VLSE",
                section(LinkSection::Podcasts),
            ),
            (
                "https://music.youtube.com/playlist?list=SE",
                section(LinkSection::Podcasts),
            ),
            (
                "https://music.youtube.com/browse/FEmusic_library_non_music_audio_list",
                section(LinkSection::Podcasts),
            ),
            (
                "https://music.youtube.com/browse/FEmusic_library_non_music_audio_channels_list",
                section(LinkSection::Podcasts),
            ),
            (
                "https://music.youtube.com/podcast/12345678901",
                episode("12345678901"),
            ),
            ("rutawave://watch?v=a&v=b", track("a", None)),
        ] {
            assert_eq!(MusicLink::parse(address), Some(expected), "{address}");
        }
    }

    #[test]
    fn refuses_everything_else() {
        let long_id = format!("rutawave://watch?v={}", "a".repeat(65));
        let long_query = format!("rutawave://search?q={}", "a".repeat(201));
        let long_marks = format!("rutawave://search?q=e{}", "%CC%81".repeat(201));
        for address in [
            "http://music.youtube.com/watch?v=abc",
            "https://music.youtube.com./watch?v=abc",
            "https://music.youtube.com.evil.com/watch?v=abc",
            "https://www.youtube.com/watch?v=abc",
            "https://youtu.be/abc",
            "https://user@music.youtube.com/watch?v=abc",
            "https://music.youtube.com:8443/watch?v=abc",
            "redwave://watch?v=abc",
            "file:///etc/passwd",
            "rutawave://watch",
            "rutawave://watch?v=a%2Fb",
            "rutawave://watch?v=abc&list=%3Cx%3E",
            &long_id,
            "rutawave://playlist",
            "rutawave://browse/%2e%2e",
            "rutawave://browse/FEunknown",
            "rutawave://browse/MPEDbad",
            "rutawave://browse/VLPL1/extra",
            "rutawave://channel/abc",
            "rutawave://search",
            "rutawave://search?q=%0A%0A",
            &long_query,
            &long_marks,
            "rutawave://search?q=%E2%80%8B%E2%80%8E%E2%81%A0",
            "rutawave://unknown",
            "rutawave://explore/extra",
            "rutawave://watch?v=",
            "rutawave://watch?v=a%20b",
            "rutawave://watch?v=caf%C3%A9",
            "rutawave://watch?v=abc&list=",
            "rutawave://watch?list=PL1",
            "rutawave://playlist?list=a.b",
            "rutawave://podcast/a%2Fb",
            "rutawave://podcast/",
            "rutawave://channel/UC%2e%2e",
            "https://music.youtube.com/browse/",
            "https://music.youtube.com/%zz",
            "",
            "--flag",
        ] {
            assert_eq!(MusicLink::parse(address), None, "{address}");
        }
    }

    #[test]
    fn reads_an_internet_shortcut() {
        let shortcut = "\u{feff}[{000214A0}]\r\nProp3=19,2\r\n[InternetShortcut]\r\nIDList=\r\n\
                        URL=https://music.youtube.com/watch?v=abc\r\n";
        assert_eq!(MusicLink::from_shortcut(shortcut), Some(track("abc", None)));
        for other in [
            "nope",
            "[InternetShortcut]\nOther=x",
            "URL=https://music.youtube.com/",
            "[InternetShortcut]\nURL=https://example.com/",
        ] {
            assert_eq!(MusicLink::from_shortcut(other), None, "{other}");
        }
    }
}
