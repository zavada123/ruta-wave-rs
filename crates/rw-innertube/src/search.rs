//! Search results.

use rw_domain::catalog::{
    Correction, Item, PastSearch, Results, SearchFilter, SearchKind, SearchPage, SearchSection,
    Subscription, Suggestions, Target, Token,
};
use serde_json::Value;

use crate::items::{item, top_card, top_subscription};
use crate::json::{list, string, text_at};
use crate::page::continuation;

/// The filter for profiles of private people, which have no page here.
const PROFILE_FILTER: &str = "EgWKAQJY";

/// How many matches of one kind the unfiltered results show.
const SECTION_LIMIT: usize = 4;

/// The order of the groups, and how the filter for each kind starts, best one first.
const KINDS: [(SearchKind, &[&str]); 7] = [
    (SearchKind::Songs, &["EgWKAQII"]),
    (SearchKind::Videos, &["EgWKAQIQ"]),
    (SearchKind::Albums, &["EgWKAQIY"]),
    (SearchKind::Artists, &["EgWKAQIg"]),
    // Playlists of the community before the featured ones.
    (SearchKind::Playlists, &["EgeKAQQoAEAB", "EgeKAQQoADgB"]),
    (SearchKind::Podcasts, &["EgWKAQJQ"]),
    (SearchKind::Episodes, &["EgWKAQJI"]),
];

/// Results of a search, or the next part of a filtered list. `None` when the answer holds neither.
pub(crate) fn search(answer: &Value) -> Option<SearchPage> {
    if let Some(more) = answer.pointer("/continuationContents/musicShelfContinuation") {
        return Some(SearchPage {
            filters: Vec::new(),
            correction: None,
            top: None,
            top_subscription: None,
            results: Results::Filtered {
                items: list(more, "/contents").iter().filter_map(item).collect(),
                continuation: continuation(more),
            },
        });
    }
    let sections = answer.pointer(
        "/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer",
    )?;

    let blocks = list(sections, "/contents");
    let has_card = blocks
        .iter()
        .any(|block| block.get("musicCardShelfRenderer").is_some());
    let mut top: Option<Item> = None;
    let mut followed: Option<Subscription> = None;
    let mut rows: Vec<&Value> = Vec::new();
    let mut next: Option<Token> = None;
    for (index, block) in blocks.iter().enumerate() {
        if let Some(card) = block.get("musicCardShelfRenderer") {
            if top.is_none() {
                top = top_card(card);
                followed = top.as_ref().and_then(|_| top_subscription(card));
            }
        } else if block.get("itemSectionRenderer").is_some() {
            rows.extend(list(block, "/itemSectionRenderer/contents"));
        } else if let Some(shelf) = block.get("musicShelfRenderer") {
            let mut contents = list(shelf, "/contents");
            // Without a card the best match comes alone in an untitled first shelf.
            if index == 0
                && !has_card
                && shelf.get("title").is_none()
                && let Some(best) = contents.first().and_then(item)
            {
                top = Some(best);
                contents = contents.get(1..).unwrap_or_default();
            }
            rows.extend(contents);
            next = next.or_else(|| continuation(shelf));
        }
    }

    let filters = filters(sections);
    let items: Vec<Item> = rows.iter().filter_map(|row| item(row)).collect();
    let results = if filters.iter().any(|filter| filter.selected) {
        Results::Filtered {
            items,
            continuation: next,
        }
    } else {
        Results::Grouped {
            sections: grouped(&items, &filters),
        }
    };
    Some(SearchPage {
        correction: rows.iter().find_map(|row| correction(row)),
        filters,
        top,
        top_subscription: followed,
        results,
    })
}

/// The first few matches of each kind, in a fixed order. Empty kinds are left out.
fn grouped(items: &[Item], filters: &[SearchFilter]) -> Vec<SearchSection> {
    KINDS
        .iter()
        .filter_map(|&(kind, prefixes)| {
            let found: Vec<Item> = items
                .iter()
                .filter(|item| kind_of(&item.target) == Some(kind))
                .take(SECTION_LIMIT)
                .cloned()
                .collect();
            let more = prefixes.iter().find_map(|prefix| {
                filters
                    .iter()
                    .find(|filter| filter.params.as_str().starts_with(prefix))
                    .map(|filter| filter.params.clone())
            });
            (!found.is_empty()).then_some(SearchSection {
                kind,
                items: found,
                more,
            })
        })
        .collect()
}

fn kind_of(target: &Target) -> Option<SearchKind> {
    match target {
        Target::Song { video: false, .. } => Some(SearchKind::Songs),
        Target::Song { video: true, .. } => Some(SearchKind::Videos),
        Target::Episode { .. } => Some(SearchKind::Episodes),
        Target::Album { .. } => Some(SearchKind::Albums),
        Target::Artist { .. } => Some(SearchKind::Artists),
        Target::Playlist { .. } => Some(SearchKind::Playlists),
        Target::Podcast { .. } => Some(SearchKind::Podcasts),
        Target::Link { .. } => None,
    }
}

fn filters(sections: &Value) -> Vec<SearchFilter> {
    list(sections, "/header/chipCloudRenderer/chips")
        .iter()
        .filter_map(|block| {
            let chip = block.get("chipCloudChipRenderer")?;
            let params = string(chip, "/navigationEndpoint/searchEndpoint/params")?;
            if params.starts_with(PROFILE_FILTER) {
                return None;
            }
            Some(SearchFilter {
                title: text_at(chip, "/text")?,
                params: params.parse().ok()?,
                selected: chip.get("isSelected").and_then(Value::as_bool) == Some(true),
            })
        })
        .collect()
}

fn correction(block: &Value) -> Option<Correction> {
    let renderer = block
        .get("showingResultsForRenderer")
        .or_else(|| block.get("didYouMeanRenderer"))?;
    Some(Correction {
        corrected: string(renderer, "/correctedQueryEndpoint/searchEndpoint/query")?.to_owned(),
        original: string(renderer, "/originalQueryEndpoint/searchEndpoint/query")?.to_owned(),
        original_params: string(renderer, "/originalQueryEndpoint/searchEndpoint/params")
            .and_then(|params| params.parse().ok()),
    })
}

/// What the search field offers. An answer with nothing in it offers nothing.
pub(crate) fn suggestions(answer: &Value) -> Suggestions {
    let mut found = Suggestions::default();
    let blocks = list(answer, "/contents")
        .iter()
        .flat_map(|section| list(section, "/searchSuggestionsSectionRenderer/contents"));
    for block in blocks {
        if let Some(renderer) = block.get("searchSuggestionRenderer") {
            found.queries.extend(suggested(renderer));
        } else if let Some(renderer) = block.get("historySuggestionRenderer") {
            let token = renderer
                .pointer("/serviceEndpoint/feedbackEndpoint/feedbackToken")
                .and_then(Value::as_str)
                .and_then(|token| token.parse().ok());
            // Without its token a search could not be forgotten.
            if let (Some(query), Some(token)) = (suggested(renderer), token) {
                found.history.push(PastSearch { query, token });
            }
        } else if let Some(item) = item(block) {
            found.items.push(item);
        }
    }
    found
}

fn suggested(renderer: &Value) -> Option<String> {
    renderer
        .pointer("/navigationEndpoint/searchEndpoint/query")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| text_at(renderer, "/suggestion"))
        .filter(|query| !query.is_empty())
}
