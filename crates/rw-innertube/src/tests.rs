//! The parsers against answers captured from the site.

#![allow(
    clippy::assert_is_empty,
    reason = "printing whole shelves on failure helps nobody"
)]

use std::fs;
use std::path::Path;

use rw_domain::catalog::{
    Entity, Header, Item, Layout, LibraryPage, Lyrics, Page, PlainLyrics, PodcastSection, Rating,
    Results, SearchKind, SearchPage, SearchSection, Shelf, Suggestions, Target, Token,
};
use serde_json::{Value, json};

use crate::next::{self, Words};
use crate::{Error, entity, library, page, playlists, search};
use rw_domain::PlaylistId;
use rw_domain::playlist::{
    PlaylistChanges, PlaylistDescription, PlaylistDraft, PlaylistMove, Privacy,
};

fn answer(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

fn browse(text: &str) -> Page {
    page::page(&answer(text)).unwrap()
}

fn results(text: &str) -> SearchPage {
    search::search(&answer(text)).unwrap()
}

fn shelf<'a>(page: &'a Page, title: &str) -> &'a Shelf {
    page.shelves
        .iter()
        .find(|shelf| shelf.title.as_deref() == Some(title))
        .unwrap()
}

fn all_items(page: &Page) -> impl Iterator<Item = &Item> {
    page.shelves.iter().flat_map(|shelf| &shelf.items)
}

#[test]
fn home_has_filters_shelves_and_more_to_come() {
    let home = browse(include_str!("../tests/fixtures/home.json"));
    assert_eq!(home.chips.len(), 10);
    assert!(
        home.chips.iter().all(
            |chip| chip.page.browse_id.as_str() == "FEmusic_home" && chip.page.params.is_some()
        )
    );
    let titles: Vec<_> = home
        .shelves
        .iter()
        .filter_map(|shelf| shelf.title.as_deref())
        .collect();
    assert_eq!(titles, ["Morning boost", "It's autumn"]);
    assert_eq!(
        home.continuation.map(String::from).as_deref(),
        Some("PLACEHOLDER_CONTINUATION_1")
    );
}

#[test]
fn a_mix_card_plays_through_its_button() {
    let home = browse(include_str!("../tests/fixtures/home.json"));
    let mix = &shelf(&home, "It's autumn").items[0];
    let Target::Playlist { page, playlist_id } = &mix.target else {
        panic!("not a playlist: {mix:?}");
    };
    assert!(page.browse_id.as_str().starts_with("VL"));
    assert!(playlist_id.as_ref().unwrap().as_str().starts_with("RDCLAK"));
    assert!(
        mix.thumbnail
            .as_deref()
            .unwrap()
            .starts_with("https://yt3.googleusercontent.com/")
    );
}

#[test]
fn the_next_part_of_home_reads_like_a_page() {
    let more = browse(include_str!("../tests/fixtures/home-continuation.json"));
    assert!(!more.shelves.is_empty());
}

#[test]
fn a_signed_in_home_has_a_strapline_and_liked_music() {
    let home = browse(include_str!("../tests/fixtures/home-signed-in.json"));
    let again = shelf(&home, "Listen again");
    assert_eq!(again.strapline.as_deref(), Some("Placeholder Name"));
    let liked = again.items.last().unwrap();
    let Target::Playlist { page, .. } = &liked.target else {
        panic!("not a playlist: {liked:?}");
    };
    assert_eq!(page.browse_id.as_str(), "VLLM");
}

#[test]
fn new_albums_know_what_to_play() {
    let releases = browse(include_str!("../tests/fixtures/new-releases.json"));
    let albums: Vec<_> = all_items(&releases)
        .filter_map(|item| match &item.target {
            Target::Album { playlist_id, .. } => Some(playlist_id),
            _ => None,
        })
        .collect();
    assert!(!albums.is_empty());
    assert!(albums.iter().all(|id| {
        id.as_ref()
            .is_some_and(|id| id.as_str().starts_with("OLAK5uy"))
    }));
}

#[test]
fn moods_are_coloured_links() {
    let explore = browse(include_str!("../tests/fixtures/explore.json"));
    let moods = shelf(&explore, "Moods & genres");
    assert!(
        moods
            .items
            .iter()
            .all(|item| item.stripe.is_some() && matches!(item.target, Target::Link { .. }))
    );
    assert!(moods.more.is_some());

    let all = browse(include_str!("../tests/fixtures/moods-and-genres.json"));
    assert!(all.shelves.iter().all(|shelf| shelf.layout == Layout::Grid));
    assert!(
        !browse(include_str!("../tests/fixtures/mood-category.json"))
            .shelves
            .is_empty()
    );
}

#[test]
fn charts_and_album_grids_are_read() {
    let charts = browse(include_str!("../tests/fixtures/charts.json"));
    assert!(all_items(&charts).any(|item| item.rank.is_some()));
    let albums = browse(include_str!("../tests/fixtures/more-albums.json"));
    assert_eq!(albums.shelves[0].layout, Layout::Grid);
}

fn sections(page: &SearchPage) -> &[SearchSection] {
    match &page.results {
        Results::Grouped { sections } => sections,
        Results::Filtered { .. } => panic!("not grouped"),
    }
}

fn filtered(page: &SearchPage) -> (&[Item], Option<&Token>) {
    match &page.results {
        Results::Filtered {
            items,
            continuation,
        } => (items, continuation.as_ref()),
        Results::Grouped { .. } => panic!("not filtered"),
    }
}

#[test]
fn search_has_a_best_match_and_groups_by_kind() {
    let found = results(include_str!("../tests/fixtures/search.json"));
    assert!(found.top.is_some());
    assert!(!found.filters.is_empty());
    let groups = sections(&found);
    let kinds: Vec<_> = groups.iter().map(|group| group.kind).collect();
    assert_eq!(
        kinds,
        [
            SearchKind::Songs,
            SearchKind::Videos,
            SearchKind::Albums,
            SearchKind::Artists,
            SearchKind::Playlists,
            SearchKind::Podcasts,
            SearchKind::Episodes,
        ]
    );
    assert!(
        groups
            .iter()
            .all(|group| (1..=4).contains(&group.items.len()))
    );
    assert!(groups[0].more.is_some());
}

#[test]
fn a_filtered_search_names_artists_and_albums_and_continues() {
    let songs = results(include_str!("../tests/fixtures/search-songs.json"));
    let (items, continuation) = filtered(&songs);
    assert!(continuation.is_some());
    assert!(items.iter().all(|item| item.duration.is_some()));
    assert_eq!(items[0].artists[0].name, "Radiohead");
    assert_eq!(items[0].album.as_ref().unwrap().name, "Creep");
    let more = results(include_str!(
        "../tests/fixtures/search-songs-continuation.json"
    ));
    assert!(!filtered(&more).0.is_empty());
}

#[test]
fn charts_name_their_countries() {
    let charts = browse(include_str!("../tests/fixtures/charts.json"));
    let codes: Vec<_> = charts
        .countries
        .iter()
        .map(|country| country.code.as_str())
        .collect();
    assert_eq!(codes, ["ZZ", "AR", "DE", "US"]);
    assert!(
        charts
            .countries
            .iter()
            .all(|country| !country.name.is_empty())
    );
    assert_eq!(charts.country.map(String::from).as_deref(), Some("US"));
}

#[test]
fn a_corrected_search_says_so() {
    let found = results(include_str!("../tests/fixtures/search-correction.json"));
    let correction = found.correction.unwrap();
    assert_eq!(correction.original, "radiohed");
    assert_eq!(correction.corrected, "radiohead");
}

#[test]
fn a_search_without_results_is_empty_not_broken() {
    let found = results(include_str!("../tests/fixtures/search-empty.json"));
    assert!(sections(&found).is_empty() && found.top.is_none());
}

#[test]
fn a_missing_page_is_not_a_page() {
    let missing = answer(include_str!("../tests/fixtures/playlist-missing.json"));
    assert_eq!(page::page(&missing), None);
}

#[test]
fn a_token_from_the_site_passes_the_check() {
    "4qmFsgKEAhIMRkVtdXNpY19ob21lGtQBQ0FSNnZ3RjZiMmR4TDFrd1JEUkRhbmRV%3D"
        .parse::<Token>()
        .unwrap();
}

#[test]
fn a_playlist_starts_with_the_first_track_of_its_queue() {
    let found = next::first_track(&answer(include_str!("../tests/fixtures/next-album.json")));
    assert_eq!(found, "jNY_wLukVW0".parse().ok());
    assert_eq!(next::first_track(&answer("{}")), None);
}

#[test]
fn a_radio_names_itself_its_other_selections_and_its_tabs() {
    let radio = next::details(&answer(include_str!("../tests/fixtures/next-radio.json"))).unwrap();
    assert_eq!(radio.playing_from.as_deref(), Some("Airbag Mix"));
    assert_eq!(radio.source, None);
    assert_eq!(radio.chips.len(), 13);
    assert_eq!(radio.chips[0].title, "All");
    assert!(radio.chips[0].selected);
    assert!(!radio.chips[1].selected);
    assert_eq!(radio.chips[1].playlist_id.as_str(), "RDATpYvjNY_wLukVW0");
    let lyrics = radio.lyrics.unwrap();
    assert_eq!(lyrics.browse_id.as_str(), "MPLYt_yXhSI4FCUo6-1");
    let related = radio.related.unwrap();
    assert_eq!(related.browse_id.as_str(), "MPTRt_yXhSI4FCUo6-1");
}

#[test]
fn an_album_queue_leads_back_to_its_list_and_a_song_may_have_no_words() {
    let album = next::details(&answer(include_str!("../tests/fixtures/next-album.json"))).unwrap();
    assert_eq!(album.playing_from.as_deref(), Some("OK Computer"));
    let source = album.source.unwrap();
    assert_eq!(
        source.browse_id.as_str(),
        "VLOLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4"
    );
    assert!(album.chips.is_empty());

    let silent = next::details(&answer(include_str!(
        "../tests/fixtures/next-no-lyrics.json"
    )))
    .unwrap();
    assert_eq!(silent.lyrics, None);
    assert!(silent.related.is_some());
    assert_eq!(next::details(&answer("{}")), None);
}

fn plain(text: &str) -> PlainLyrics {
    let Some(Words::Some(words)) = next::plain_lyrics(&answer(text)) else {
        panic!("no words");
    };
    words
}

#[test]
fn words_come_as_one_text_or_not_at_all() {
    let words = plain(include_str!("../tests/fixtures/lyrics.json"));
    assert_eq!(
        words.text,
        "Placeholder line 1\nPlaceholder line 2\n\nPlaceholder line 3"
    );
    assert_eq!(words.source.as_deref(), Some("Source: LyricFind"));
    let none = next::plain_lyrics(&answer(include_str!("../tests/fixtures/lyrics-none.json")));
    assert_eq!(none, Some(Words::None));
    assert_eq!(next::plain_lyrics(&answer("{}")), None);
}

#[test]
fn timed_words_are_in_order_and_each_line_ends() {
    let timed =
        next::timed_lyrics(&answer(include_str!("../tests/fixtures/timed-lyrics.json"))).unwrap();
    assert!(timed.lines.len() > 3);
    assert!(timed.source.is_some());
    assert!(timed.lines.windows(2).all(
        |pair| matches!(pair, [line, next] if line.start_ms <= next.start_ms
                && line.end_ms.is_some_and(|end| end <= next.start_ms))
    ));
    for name in [
        include_str!("../tests/fixtures/timed-lyrics-none.json"),
        include_str!("../tests/fixtures/timed-lyrics-untimed.json"),
        "{}",
    ] {
        assert_eq!(next::timed_lyrics(&answer(name)), None);
    }
}

#[test]
fn a_guest_is_offered_words_and_ready_results() {
    let found = search::suggestions(&answer(include_str!("../tests/fixtures/suggestions.json")));
    assert_eq!(found.queries, ["radiohead", "radioactive", "radio"]);
    assert!(found.history.is_empty());
    let names: Vec<_> = found.items.iter().map(|item| item.title.as_str()).collect();
    assert_eq!(names.len(), 3);
    assert_eq!(&names[..2], ["Radiohead", "Radioactive"]);
}

#[test]
fn past_searches_come_with_what_forgets_them() {
    let text = include_str!("../tests/fixtures/suggestions-history.json");
    let found = search::suggestions(&answer(text));
    let past: Vec<_> = found
        .history
        .iter()
        .map(|past| (past.query.as_str(), past.token.as_str()))
        .collect();
    assert_eq!(
        past,
        [
            ("placeholder query 1", "PLACEHOLDER_FEEDBACK_1"),
            ("placeholder query 2", "PLACEHOLDER_FEEDBACK_2"),
        ]
    );
    let untold = r#"{"contents":[{"searchSuggestionsSectionRenderer":{"contents":[
        {"historySuggestionRenderer":{"navigationEndpoint":{"searchEndpoint":{"query":"q"}}}},
        {"unknownRenderer":{}}]}}]}"#;
    assert_eq!(search::suggestions(&answer(untold)), Suggestions::default());
    assert_eq!(search::suggestions(&answer("{}")), Suggestions::default());
}

#[test]
fn related_music_comes_in_shelves_with_a_word_about_the_artist() {
    let related = next::related(&answer(include_str!("../tests/fixtures/related.json"))).unwrap();
    assert!(related.shelves.len() >= 3);
    assert!(related.shelves.iter().all(|shelf| !shelf.items.is_empty()));
    let about = related.about.unwrap();
    assert!(about.text.starts_with("Radiohead are"));
    // The site at times says there is nothing where there is.
    let nothing = next::related(&answer(r#"{"contents":{"messageRenderer":{}}}"#)).unwrap();
    assert!(nothing.shelves.is_empty() && nothing.about.is_none());
}

fn album() -> (Header, Vec<Item>, Vec<Shelf>) {
    let Some(Entity::Album {
        header,
        tracks,
        shelves,
    }) = entity::album(&answer(include_str!("../tests/fixtures/album.json")))
    else {
        panic!("not an album");
    };
    (*header, tracks, shelves)
}

#[test]
fn an_album_has_its_header_numbered_tracks_and_other_shelves() {
    let (header, tracks, shelves) = album();
    assert_eq!(header.title, "OK Computer");
    assert_eq!(header.subtitle.as_deref(), Some("Album • 1997"));
    assert_eq!(header.details.as_deref(), Some("12 songs • 53 minutes"));
    let owner = &header.owners[0];
    assert_eq!(owner.name, "Radiohead");
    assert_eq!(
        owner.page.as_ref().unwrap().browse_id.as_str(),
        "UCr_iyUANcn9OX_yy9piYoLw"
    );
    let play = header.play.unwrap();
    assert!(
        play.playlist_id
            .clone()
            .unwrap()
            .as_str()
            .starts_with("OLAK5uy_")
    );
    let shuffle = header.shuffle.unwrap();
    assert_eq!(shuffle.playlist_id, play.playlist_id);
    assert!(shuffle.params.is_some());
    let radio = header.radio.unwrap();
    assert!(radio.playlist_id.unwrap().as_str().starts_with("RDAMPL"));

    let numbers: Vec<_> = tracks
        .iter()
        .map(|track| track.rank.unwrap().position)
        .collect();
    assert_eq!(numbers, [1, 2, 3]);
    assert_eq!(tracks[0].title, "Airbag");
    assert_eq!(tracks[0].duration.as_deref(), Some("4:48"));
    assert!(tracks.iter().all(|track| matches!(
        &track.target,
        Target::Song { playlist_id, .. } if *playlist_id == play.playlist_id
    )));
    assert_eq!(shelves.len(), 2);
    assert!(shelves.iter().all(|shelf| shelf.layout == Layout::Cards));
}

#[test]
fn an_artist_has_the_buttons_the_shelves_and_the_story() {
    let Some(Entity::Artist { artist }) =
        entity::artist(&answer(include_str!("../tests/fixtures/artist.json")))
    else {
        panic!("not an artist");
    };
    assert_eq!(artist.name, "Radiohead");
    assert!(artist.thumbnail.is_some());
    assert_eq!(artist.subscribers.as_deref(), Some("5.47M subscribers"));
    // The channel to follow is not the page's own identifier.
    let subscription = artist.subscription.unwrap();
    assert_eq!(subscription.channel_id.as_str(), "UCq19-LqvG35A-30oyAiPiqA");
    assert!(!subscription.subscribed);
    assert!(artist.shuffle.is_some());
    assert!(
        artist
            .radio
            .unwrap()
            .playlist_id
            .unwrap()
            .as_str()
            .starts_with("RD")
    );
    let titles: Vec<_> = artist
        .shelves
        .iter()
        .filter_map(|shelf| shelf.title.as_deref())
        .collect();
    assert_eq!(
        titles,
        [
            "Top songs",
            "Albums",
            "Singles & EPs",
            "Videos",
            "Live performances",
            "Featured on",
            "Playlists by Radiohead",
            "Fans might also like",
        ]
    );
    let top = &artist.shelves[0];
    assert_eq!(top.layout, Layout::List);
    assert!(
        top.more
            .as_ref()
            .unwrap()
            .browse_id
            .as_str()
            .starts_with("VLOLAK5uy_")
    );
    assert!(artist.description.unwrap().starts_with("Radiohead are"));
    assert_eq!(artist.views.as_deref(), Some("5,409,889,352 views"));
}

#[test]
fn a_podcast_authors_channel_is_an_artist_page_too() {
    let Some(Entity::Artist { artist }) = entity::artist(&answer(include_str!(
        "../tests/fixtures/artist-podcast-channel.json"
    ))) else {
        panic!("not an artist");
    };
    let titles: Vec<_> = artist
        .shelves
        .iter()
        .filter_map(|shelf| shelf.title.as_deref())
        .collect();
    assert_eq!(titles, ["Відео", "Списки відтворення"]);
}

#[test]
fn a_playlist_has_an_owner_tracks_and_both_tokens() {
    let Some(Entity::Playlist {
        header,
        tracks,
        continuation,
        related,
        ..
    }) = entity::playlist(&answer(include_str!("../tests/fixtures/playlist.json")))
    else {
        panic!("not a playlist");
    };
    assert_eq!(header.title, "Classic Rock's Greatest Hits");
    assert_eq!(header.details.as_deref(), Some("117 songs • 7+ hours"));
    assert_eq!(header.owners[0].name, "YouTube Music");
    assert_eq!(header.owners[0].page, None);
    let titles: Vec<_> = tracks.iter().map(|track| track.title.as_str()).collect();
    assert_eq!(
        titles,
        ["Every Breath You Take Video", "Dream On", "Thunderstruck"]
    );
    assert_eq!(tracks[1].artists[0].name, "Aerosmith");
    assert_eq!(tracks[1].rank, None);
    assert_eq!(
        continuation.map(String::from).as_deref(),
        Some("PLACEHOLDER_CONTINUATION_1")
    );
    assert_eq!(
        related.map(String::from).as_deref(),
        Some("PLACEHOLDER_CONTINUATION_2")
    );
}

#[test]
fn an_own_playlist_and_the_next_rows_read_the_same_way() {
    let Some(Entity::Playlist { header, tracks, .. }) =
        entity::playlist(&answer(include_str!("../tests/fixtures/playlist-own.json")))
    else {
        panic!("not a playlist");
    };
    assert_eq!(header.title, "Placeholder own playlist");
    assert_eq!(tracks.len(), 2);
    let next = entity::more_tracks(&answer(include_str!(
        "../tests/fixtures/playlist-continuation.json"
    )))
    .unwrap();
    assert_eq!(next.items.len(), 3);
    assert_eq!(entity::more_tracks(&answer("{}")), None);
}

#[test]
fn rows_say_what_the_account_thinks_of_them() {
    let ratings = |text: &str| {
        let Some(Entity::Playlist { tracks, .. }) = entity::playlist(&answer(text)) else {
            panic!("not a playlist");
        };
        tracks.iter().map(|track| track.rating).collect::<Vec<_>>()
    };
    assert_eq!(
        ratings(include_str!("../tests/fixtures/liked-music.json")),
        [Some(Rating::Like), Some(Rating::Like)]
    );
    assert!(
        ratings(include_str!("../tests/fixtures/playlist-own.json"))
            .contains(&Some(Rating::Dislike))
    );
}

#[test]
fn a_show_has_episodes_with_what_was_heard_of_them() {
    let show = answer(include_str!("../tests/fixtures/podcast.json"));
    let Some(Entity::Podcast {
        header,
        episodes,
        continuation,
    }) = entity::podcast(&show)
    else {
        panic!("not a show");
    };
    assert_eq!(header.title, "The Joe Rogan Experience");
    assert_eq!(header.owners[0].name, "PowerfulJRE");
    assert!(header.owners[0].page.is_some());
    assert!(header.play.is_none());
    assert_eq!(episodes.len(), 3);
    assert_eq!(episodes[0].duration.as_deref(), Some("2 hr 53 min"));
    assert_eq!(episodes[0].played, Some(0));
    assert!(
        episodes[0]
            .description
            .as_deref()
            .unwrap()
            .starts_with("Deric Poston")
    );
    assert!(continuation.is_some());

    let saved = answer(include_str!("../tests/fixtures/podcast-saved.json"));
    let Some(Entity::Podcast { episodes, .. }) = entity::podcast(&saved) else {
        panic!("not a show");
    };
    let heard: Vec<_> = episodes
        .iter()
        .filter_map(|episode| episode.played)
        .collect();
    assert_eq!(heard, [30, 100, 0]);

    let next = entity::more_episodes(&answer(include_str!(
        "../tests/fixtures/podcast-continuation.json"
    )))
    .unwrap();
    assert_eq!(next.items.len(), 3);
}

#[test]
fn the_podcasts_page_has_shows_episodes_set_aside_and_channels() {
    let shows = podcasts(
        PodcastSection::Shows,
        include_str!("../tests/fixtures/library-podcasts.json"),
    );
    let titles: Vec<_> = shows.items.iter().map(|item| item.title.as_str()).collect();
    // The automatic lists among the cards are not shows.
    assert_eq!(titles, ["DOU News", "DOU Podcast"]);
    assert!(shows.sorts.is_empty());

    let later = podcasts(
        PodcastSection::Episodes,
        include_str!("../tests/fixtures/episodes-for-later.json"),
    );
    assert_eq!(later.items.len(), 1);
    assert_eq!(later.items[0].duration.as_deref(), Some("1:59:28"));
    assert_eq!(later.continuation, None);
    let mixed = podcasts(
        PodcastSection::Episodes,
        include_str!("../tests/fixtures/episodes-for-later-mixed.json"),
    );
    // Only episodes, whatever else the list holds.
    assert!(
        mixed
            .items
            .iter()
            .all(|item| matches!(item.target, Target::Episode { .. }))
    );
    assert_eq!(mixed.items.len(), 2);
    assert!(mixed.continuation.is_some());
    let none = podcasts(
        PodcastSection::Episodes,
        include_str!("../tests/fixtures/episodes-for-later-empty.json"),
    );
    assert!(none.items.is_empty() && none.continuation.is_none());

    let channels = podcasts(
        PodcastSection::Channels,
        include_str!("../tests/fixtures/library-podcast-channels.json"),
    );
    assert_eq!(channels.items[0].title, "fwdays");
    assert!(matches!(channels.items[0].target, Target::Artist { .. }));
    assert!(channels.continuation.is_some());
}

#[test]
fn each_part_of_the_podcasts_page_goes_on_in_its_own_way() {
    let episodes = library::more_podcasts(
        PodcastSection::Episodes,
        &answer(include_str!(
            "../tests/fixtures/episodes-for-later-continuation.json"
        )),
    )
    .unwrap();
    assert_eq!(episodes.items.len(), 1);
    let channels = library::more_podcasts(
        PodcastSection::Channels,
        &answer(include_str!(
            "../tests/fixtures/library-podcast-channels-continuation.json"
        )),
    )
    .unwrap();
    assert_eq!(channels.items[0].title, "DOU");
    for section in [
        PodcastSection::Shows,
        PodcastSection::Episodes,
        PodcastSection::Channels,
    ] {
        assert_eq!(library::more_podcasts(section, &answer("{}")), None);
    }
}

fn podcasts(section: PodcastSection, text: &str) -> LibraryPage {
    library::podcasts(section, &answer(text)).unwrap()
}

/// The interface tests show what the app would send for these answers. CI fails if the
/// committed files are out of date.
#[test]
fn export_pages_for_the_interface_tests() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures");
    let pages = [
        ("home", include_str!("../tests/fixtures/home.json")),
        (
            "home-continuation",
            include_str!("../tests/fixtures/home-continuation.json"),
        ),
        ("explore", include_str!("../tests/fixtures/explore.json")),
        (
            "new-releases",
            include_str!("../tests/fixtures/new-releases.json"),
        ),
        ("charts", include_str!("../tests/fixtures/charts.json")),
        (
            "moods",
            include_str!("../tests/fixtures/moods-and-genres.json"),
        ),
    ];
    let searches = [
        ("search", include_str!("../tests/fixtures/search.json")),
        (
            "search-songs",
            include_str!("../tests/fixtures/search-songs.json"),
        ),
        (
            "search-songs-more",
            include_str!("../tests/fixtures/search-songs-continuation.json"),
        ),
        (
            "search-corrected",
            include_str!("../tests/fixtures/search-correction.json"),
        ),
        (
            "search-empty",
            include_str!("../tests/fixtures/search-empty.json"),
        ),
    ];
    let write = |name: &str, json: String| {
        fs::write(folder.join(format!("{name}.json")), json + "\n").unwrap();
    };
    for (name, text) in pages {
        write(name, serde_json::to_string_pretty(&browse(text)).unwrap());
    }
    for (name, text) in searches {
        write(name, serde_json::to_string_pretty(&results(text)).unwrap());
    }
    let entity_page = |parse: fn(&Value) -> Option<Entity>, text: &str| {
        serde_json::to_string_pretty(&parse(&answer(text)).unwrap()).unwrap()
    };
    write(
        "album",
        entity_page(entity::album, include_str!("../tests/fixtures/album.json")),
    );
    write(
        "artist",
        entity_page(
            entity::artist,
            include_str!("../tests/fixtures/artist.json"),
        ),
    );
    write(
        "playlist",
        entity_page(
            entity::playlist,
            include_str!("../tests/fixtures/playlist.json"),
        ),
    );
    write(
        "playlist-own",
        entity_page(
            entity::playlist,
            include_str!("../tests/fixtures/playlist-own.json"),
        ),
    );
    write(
        "liked-music",
        entity_page(
            entity::playlist,
            include_str!("../tests/fixtures/liked-music.json"),
        ),
    );
    write(
        "podcast",
        entity_page(
            entity::podcast,
            include_str!("../tests/fixtures/podcast-saved.json"),
        ),
    );
    let shows = include_str!("../tests/fixtures/podcast-continuation.json");
    write(
        "podcast-more",
        serde_json::to_string_pretty(&entity::more_episodes(&answer(shows)).unwrap()).unwrap(),
    );
    let tracks = include_str!("../tests/fixtures/playlist-continuation.json");
    write(
        "playlist-more",
        serde_json::to_string_pretty(&entity::more_tracks(&answer(tracks)).unwrap()).unwrap(),
    );
}

/// What the podcasts page is sent, for the same tests.
#[test]
fn export_the_podcasts_page_for_the_interface_tests() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures");
    let write = |name: &str, json: String| {
        fs::write(folder.join(format!("{name}.json")), json + "\n").unwrap();
    };
    for (name, section, text) in [
        (
            "podcasts-shows",
            PodcastSection::Shows,
            include_str!("../tests/fixtures/library-podcasts.json"),
        ),
        (
            "podcasts-episodes",
            PodcastSection::Episodes,
            include_str!("../tests/fixtures/episodes-for-later.json"),
        ),
        (
            "podcasts-channels",
            PodcastSection::Channels,
            include_str!("../tests/fixtures/library-podcast-channels.json"),
        ),
    ] {
        let page = podcasts(section, text);
        write(name, serde_json::to_string_pretty(&page).unwrap());
    }
    let channels = include_str!("../tests/fixtures/library-podcast-channels-continuation.json");
    let more = library::more_podcasts(PodcastSection::Channels, &answer(channels)).unwrap();
    write(
        "podcasts-channels-more",
        serde_json::to_string_pretty(&more).unwrap(),
    );
}

/// What the search field and the player page are sent, for the same tests.
#[test]
fn export_what_surrounds_a_search_and_a_track_for_the_interface_tests() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures");
    let write = |name: &str, json: String| {
        fs::write(folder.join(format!("{name}.json")), json + "\n").unwrap();
    };
    let typed = include_str!("../tests/fixtures/suggestions.json");
    let past = include_str!("../tests/fixtures/suggestions-history.json");
    for (name, text) in [("suggestions", typed), ("suggestions-history", past)] {
        let found = search::suggestions(&answer(text));
        write(name, serde_json::to_string_pretty(&found).unwrap());
    }
    let radio = include_str!("../tests/fixtures/next-radio.json");
    write(
        "track-details",
        serde_json::to_string_pretty(&next::details(&answer(radio)).unwrap()).unwrap(),
    );
    let words = Lyrics {
        plain: Some(plain(include_str!("../tests/fixtures/lyrics.json"))),
        timed: next::timed_lyrics(&answer(include_str!("../tests/fixtures/timed-lyrics.json"))),
    };
    write("lyrics", serde_json::to_string_pretty(&words).unwrap());
    let related = include_str!("../tests/fixtures/related.json");
    write(
        "related",
        serde_json::to_string_pretty(&next::related(&answer(related)).unwrap()).unwrap(),
    );
}

fn titles(items: &[Item]) -> Vec<&str> {
    items.iter().map(|item| item.title.as_str()).collect()
}

#[test]
fn the_side_menu_lists_playlists_and_nothing_else() {
    let listed = library::guide(&answer(include_str!("../tests/fixtures/guide.json")));
    assert_eq!(
        titles(&listed),
        [
            "Liked music",
            "Placeholder playlist 1",
            "Placeholder playlist 2"
        ]
    );
    assert!(listed.iter().all(|item| item.thumbnail.is_some()));
    assert!(matches!(
        &listed[0].target,
        Target::Playlist { page, playlist_id: Some(id) }
            if page.browse_id.as_str() == "VLLM" && id.as_str() == "LM"
    ));
    let guest = include_str!("../tests/fixtures/guide-guest.json");
    assert!(library::guide(&answer(guest)).is_empty());
}

#[test]
fn a_library_part_has_its_rows_without_the_buttons_between_them() {
    let playlists = library::library(&answer(include_str!(
        "../tests/fixtures/library-playlists.json"
    )))
    .unwrap();
    // The "New playlist" card is a button of the site, not a playlist.
    assert_eq!(
        titles(&playlists.items),
        ["Liked music", "Presenting Radiohead"]
    );
    assert!(playlists.continuation.is_some());
    let orders: Vec<(&str, bool)> = playlists
        .sorts
        .iter()
        .map(|sort| (sort.title.as_str(), sort.selected))
        .collect();
    assert_eq!(
        orders,
        [
            ("Recently saved", true),
            ("A to Z", false),
            ("Z to A", false)
        ]
    );

    let songs = library::library(&answer(include_str!(
        "../tests/fixtures/library-songs.json"
    )))
    .unwrap();
    assert_eq!(songs.items.len(), 2);
    assert!(
        songs
            .items
            .iter()
            .all(|item| matches!(item.target, Target::Song { .. }) && item.duration.is_some())
    );

    for artists in [
        include_str!("../tests/fixtures/library-artists.json"),
        include_str!("../tests/fixtures/library-subscriptions.json"),
    ] {
        let page = library::library(&answer(artists)).unwrap();
        assert!(!page.items.is_empty());
        // A library artist opens the public artist page.
        assert!(page.items.iter().all(|item| matches!(
            &item.target,
            Target::Artist { page } if page.browse_id.as_str().starts_with("UC")
        )));
    }

    let albums = library::library(&answer(include_str!(
        "../tests/fixtures/library-albums.json"
    )))
    .unwrap();
    assert!(titles(&albums.items).contains(&"KID A MNESIA"));
}

#[test]
fn a_library_part_goes_on_and_can_be_listed_in_another_order() {
    let next = library::more(&answer(include_str!(
        "../tests/fixtures/library-continuation.json"
    )))
    .unwrap();
    assert_eq!(titles(&next.items), ["Presenting Radiohead"]);
    assert!(next.sorts.is_empty());

    let reordered = library::library(&answer(include_str!(
        "../tests/fixtures/library-reload.json"
    )))
    .unwrap();
    assert_eq!(titles(&reordered.items), ["Presenting Radiohead"]);
}

#[test]
fn export_the_library_for_the_interface_tests() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures");
    let write = |name: &str, json: String| {
        fs::write(folder.join(format!("{name}.json")), json + "\n").unwrap();
    };
    let listed = library::guide(&answer(include_str!("../tests/fixtures/guide.json")));
    write("sidebar", serde_json::to_string_pretty(&listed).unwrap());
    for (name, text) in [
        (
            "library-playlists",
            include_str!("../tests/fixtures/library-playlists.json"),
        ),
        (
            "library-songs",
            include_str!("../tests/fixtures/library-songs.json"),
        ),
        (
            "library-albums",
            include_str!("../tests/fixtures/library-albums.json"),
        ),
        (
            "library-artists",
            include_str!("../tests/fixtures/library-artists.json"),
        ),
    ] {
        let page = library::library(&answer(text)).unwrap();
        write(name, serde_json::to_string_pretty(&page).unwrap());
    }
}

#[test]
fn the_history_keeps_its_days_and_what_takes_a_listen_out() {
    let days = library::history(&answer(include_str!("../tests/fixtures/history.json"))).unwrap();
    let titles: Vec<&str> = days.iter().map(|day| day.title.as_str()).collect();
    assert_eq!(titles, ["Today", "Yesterday"]);
    assert_eq!(days[0].entries.len(), 2);
    assert!(days[0].entries.iter().all(|entry| entry.removal.is_some()));
    // A row whose menu offers no removal stays all the same.
    assert_eq!(days[1].entries.len(), 1);
    assert!(days[1].entries[0].removal.is_none());

    let guest = include_str!("../tests/fixtures/history-guest.json");
    assert_eq!(library::history(&answer(guest)), Some(Vec::new()));
}

#[test]
fn export_the_history_for_the_interface_tests() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures");
    let days = library::history(&answer(include_str!("../tests/fixtures/history.json"))).unwrap();
    let json = serde_json::to_string_pretty(&days).unwrap();
    fs::write(folder.join("history.json"), json + "\n").unwrap();
}

#[test]
fn the_track_that_plays_comes_with_its_rating() {
    let radio = answer(include_str!("../tests/fixtures/next-radio.json"));
    let details = next::details(&radio).unwrap();
    assert_eq!(details.rating, Some(Rating::Indifferent));

    // A button for another track says nothing about this one.
    let mut other = radio;
    *other
        .pointer_mut("/currentVideoEndpoint/watchEndpoint/videoId")
        .unwrap() = Value::from("somethingElse");
    assert_eq!(next::details(&other).unwrap().rating, None);
}

#[test]
fn a_queue_request_names_its_tracks_in_order() {
    // The shape of a `music/get_queue` answer, plain and wrapped rows.
    let queued = next::queued_tracks(&answer(
        r#"{"queueDatas":[
            {"content":{"playlistPanelVideoRenderer":{"videoId":"one"}}},
            {"content":{"playlistPanelVideoWrapperRenderer":{"primaryRenderer":
                {"playlistPanelVideoRenderer":{"videoId":"two"}}}}},
            {"content":{"automixPreviewVideoRenderer":{}}},
            {"content":{"playlistPanelVideoRenderer":{"videoId":"not an id"}}}
        ]}"#,
    ));
    let queued: Vec<&str> = queued.iter().map(rw_domain::VideoId::as_str).collect();
    assert_eq!(queued, ["one", "two"]);
    assert!(next::queued_tracks(&answer("{}")).is_empty());
}

#[test]
fn a_new_playlist_is_asked_for_with_what_was_written() {
    let mut draft = PlaylistDraft {
        title: "  Дорога  ".to_owned().try_into().unwrap(),
        description: PlaylistDescription::default(),
        privacy: Privacy::Unlisted,
        video_ids: Vec::new(),
    };
    assert_eq!(
        playlists::creation(&draft),
        json!({ "title": "Дорога", "description": "", "privacyStatus": "UNLISTED" })
    );
    draft.video_ids = vec!["one".parse().unwrap()];
    assert_eq!(
        playlists::creation(&draft).get("videoIds"),
        Some(&json!(["one"]))
    );
}

#[test]
fn tracks_go_in_without_doubles_and_come_out_by_their_place() {
    assert_eq!(
        playlists::addition(&"one".parse().unwrap()),
        json!({
            "action": "ACTION_ADD_VIDEO",
            "addedVideoId": "one",
            "dedupeOption": "DEDUPE_OPTION_SKIP",
        })
    );
    let added = playlists::added(&answer(
        r#"{"status":"STATUS_SUCCEEDED","playlistEditResults":[
            {"playlistEditVideoAddedResultData":{"videoId":"one","setVideoId":"56B44F6D10557CC6"}},
            {"somethingElse":{}},
            {"playlistEditVideoAddedResultData":{"videoId":"two"}}
        ]}"#,
    ));
    let [row] = added.as_slice() else {
        panic!("one place was made");
    };
    assert_eq!(
        playlists::removal(row),
        json!({
            "action": "ACTION_REMOVE_VIDEO",
            "setVideoId": "56B44F6D10557CC6",
            "removedVideoId": "one",
        })
    );
    assert!(playlists::added(&answer(r#"{"status":"STATUS_SUCCEEDED"}"#)).is_empty());
}

#[test]
fn the_liked_songs_are_not_edited_and_a_page_id_loses_its_prefix() {
    let id = |text: &str| text.parse::<PlaylistId>().unwrap();
    assert_eq!(playlists::editable(&id("VLPL123")), Ok("PL123"));
    assert_eq!(playlists::editable(&id("PL123")), Ok("PL123"));
    for refused in ["LM", "VLLM", "VL"] {
        assert_eq!(
            playlists::editable(&id(refused)),
            Err(Error::Unavailable),
            "{refused}"
        );
    }
}

#[test]
fn only_a_change_with_no_clear_answer_may_have_happened() {
    for may in [Error::Network, Error::Status(503), Error::Unreadable] {
        assert!(may.outcome_unknown(), "{may:?}");
    }
    for surely_not in [Error::Status(400), Error::Unauthorized, Error::Unavailable] {
        assert!(!surely_not.outcome_unknown(), "{surely_not:?}");
    }
}

fn playlist_of(text: &str) -> (Vec<Item>, bool) {
    match entity::playlist(&answer(text)).unwrap() {
        Entity::Playlist { tracks, owned, .. } => (tracks, owned),
        _ => panic!("not a playlist"),
    }
}

#[test]
fn an_own_playlist_names_the_place_of_each_track() {
    let (tracks, owned) = playlist_of(include_str!("../tests/fixtures/playlist-own.json"));
    assert!(owned);
    assert!(tracks.iter().all(|track| track.set_video_id.is_some()));
    let (_, owned) = playlist_of(include_str!("../tests/fixtures/playlist.json"));
    assert!(!owned);
}

#[test]
fn a_move_names_the_place_it_comes_before() {
    let step = PlaylistMove {
        set_video_id: "AAAA".parse().unwrap(),
        successor: Some("BBBB".parse().unwrap()),
    };
    assert_eq!(
        playlists::reorder(&step),
        json!({
            "action": "ACTION_MOVE_VIDEO_BEFORE",
            "setVideoId": "AAAA",
            "movedSetVideoIdSuccessor": "BBBB",
        })
    );
    let last = PlaylistMove {
        successor: None,
        ..step
    };
    assert_eq!(
        playlists::reorder(&last),
        json!({ "action": "ACTION_MOVE_VIDEO_BEFORE", "setVideoId": "AAAA" })
    );
}

#[test]
fn an_own_playlist_says_who_sees_it_and_takes_changes() {
    let page = entity::playlist(&answer(include_str!("../tests/fixtures/playlist-own.json")));
    let Some(Entity::Playlist { privacy, .. }) = page else {
        panic!("not a playlist");
    };
    assert_eq!(privacy, Some(Privacy::Unlisted));

    let changes: PlaylistChanges = serde_json::from_value(json!({
        "title": " Road ",
        "description": "",
        "privacy": "public",
    }))
    .unwrap();
    assert_eq!(
        playlists::rewriting(&changes),
        [
            json!({ "action": "ACTION_SET_PLAYLIST_NAME", "playlistName": "Road" }),
            json!({ "action": "ACTION_SET_PLAYLIST_DESCRIPTION", "playlistDescription": "" }),
            json!({ "action": "ACTION_SET_PLAYLIST_PRIVACY", "playlistPrivacy": "PUBLIC" }),
        ]
    );
    assert!(playlists::rewriting(&PlaylistChanges::default()).is_empty());
}

fn head_of(entity: Option<Entity>) -> Header {
    match entity.unwrap() {
        Entity::Album { header, .. }
        | Entity::Playlist { header, .. }
        | Entity::Podcast { header, .. } => *header,
        Entity::Artist { .. } => panic!("an artist's page has no header of this kind"),
    }
}

#[test]
fn a_page_says_whether_the_library_keeps_it() {
    let kept = |entity| head_of(entity).bookmark.map(|bookmark| bookmark.saved);
    let album = answer(include_str!("../tests/fixtures/album.json"));
    let bookmark = head_of(entity::album(&album)).bookmark.unwrap();
    assert!(!bookmark.saved);
    // A guest's button names no list: what the album plays stands for it.
    assert!(bookmark.playlist_id.as_str().starts_with("OLAK5uy_"));

    let show = answer(include_str!("../tests/fixtures/podcast-saved.json"));
    assert_eq!(kept(entity::podcast(&show)), Some(true));

    // One's own playlist is not kept or given up: it is deleted.
    let own = answer(include_str!("../tests/fixtures/playlist-own.json"));
    assert_eq!(kept(entity::playlist(&own)), None);
}

#[test]
fn a_best_match_who_is_an_artist_can_be_followed() {
    let card = |button: Value| {
        json!({
            "contents": { "tabbedSearchResultsRenderer": { "tabs": [{ "tabRenderer": { "content": {
                "sectionListRenderer": { "contents": [{ "musicCardShelfRenderer": {
                    "title": { "runs": [{ "text": "Placeholder artist" }] },
                    "onTap": { "browseEndpoint": {
                        "browseId": "UCplaceholder",
                        "browseEndpointContextSupportedConfigs": {
                            "browseEndpointContextMusicConfig": {
                                "pageType": "MUSIC_PAGE_TYPE_ARTIST",
                            },
                        },
                    } },
                    "buttons": [{ "subscribeButtonRenderer": button }],
                } }] },
            } } }] } },
        })
    };
    let followed = search::search(&card(
        json!({ "channelId": "UCchannel", "subscribed": true }),
    ))
    .unwrap();
    let subscription = followed.top_subscription.unwrap();
    assert_eq!(subscription.channel_id.as_str(), "UCchannel");
    assert!(subscription.subscribed);
    // Without saying whether it is followed, there is no button.
    let silent = search::search(&card(json!({ "channelId": "UCchannel" }))).unwrap();
    assert!(silent.top.is_some() && silent.top_subscription.is_none());
}
