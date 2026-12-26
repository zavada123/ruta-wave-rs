//! The parsers against answers captured from the site.

#![allow(
    clippy::assert_is_empty,
    reason = "printing whole shelves on failure helps nobody"
)]

use std::fs;
use std::path::Path;

use rw_domain::catalog::{
    Item, Layout, Page, Results, SearchKind, SearchPage, SearchSection, Shelf, Target, Token,
};
use serde_json::Value;

use crate::items::image_url;
use crate::{page, search};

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
fn pictures_come_only_from_google() {
    for good in [
        "https://lh3.googleusercontent.com/a=w120",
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

#[test]
fn a_token_from_the_site_passes_the_check() {
    "4qmFsgKEAhIMRkVtdXNpY19ob21lGtQBQ0FSNnZ3RjZiMmR4TDFrd1JEUkRhbmRV%3D"
        .parse::<Token>()
        .unwrap();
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
}
