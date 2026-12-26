//! Catalogue pages: filters and shelves.

use std::collections::HashMap;

use rw_domain::catalog::{BrowseTarget, Chip, Country, CountryCode, Layout, Page, Shelf, Token};
use serde_json::Value;

use crate::items::{browse_target, item};
use crate::json::{list, string, text_at};

/// A first page or the next part of one. `None` when the answer holds neither.
pub(crate) fn page(answer: &Value) -> Option<Page> {
    let sections = section_list(answer)?;
    Some(Page {
        title: text_at(answer, "/header/musicHeaderRenderer/title"),
        chips: chips(sections),
        shelves: list(sections, "/contents")
            .iter()
            .filter_map(shelf)
            .collect(),
        continuation: continuation(sections),
        countries: countries(answer, sections),
        country: choices(answer)
            .find(|choice| choice.get("selected").and_then(Value::as_bool) == Some(true))
            .and_then(country_code),
    })
}

/// The list of shelves of a one-column page, or of its next part.
pub(crate) fn section_list(answer: &Value) -> Option<&Value> {
    [
        "/continuationContents/sectionListContinuation",
        "/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer",
        "/contents/sectionListRenderer",
    ]
    .iter()
    .find_map(|path| answer.pointer(path))
}

/// The entries behind the country list of the charts.
fn choices(answer: &Value) -> impl Iterator<Item = &Value> {
    list(answer, "/frameworkUpdates/entityBatchUpdate/mutations")
        .iter()
        .filter_map(|mutation| mutation.pointer("/payload/musicFormBooleanChoice"))
}

fn country_code(choice: &Value) -> Option<CountryCode> {
    CountryCode::try_from(string(choice, "/opaqueToken")?.to_owned()).ok()
}

/// The names are in a menu, the codes in the form behind it; a key joins the two.
fn countries(answer: &Value, sections: &Value) -> Vec<Country> {
    let codes: HashMap<&str, CountryCode> = choices(answer)
        .filter_map(|choice| Some((string(choice, "/id")?, country_code(choice)?)))
        .collect();
    let menu = "/musicShelfRenderer/subheaders/0/musicSideAlignedItemRenderer/startItems/0/musicSortFilterButtonRenderer/menu/musicMultiSelectMenuRenderer/options";
    list(sections, "/contents")
        .iter()
        .map(|section| list(section, menu))
        .find(|options| !options.is_empty())
        .unwrap_or_default()
        .iter()
        .filter_map(|option| {
            let entry = option.get("musicMultiSelectMenuItemRenderer")?;
            Some(Country {
                code: codes.get(string(entry, "/formItemEntityKey")?)?.clone(),
                name: text_at(entry, "/title")?,
            })
        })
        .collect()
}

/// The token for the next part of a list, in any of the shapes the site uses.
pub(crate) fn continuation(renderer: &Value) -> Option<Token> {
    string(
        renderer,
        "/continuations/0/nextContinuationData/continuation",
    )
    .or_else(|| {
        string(
            renderer,
            "/continuations/0/nextRadioContinuationData/continuation",
        )
    })
    .or_else(|| {
        string(
            list(renderer, "/contents").last()?,
            "/continuationItemRenderer/continuationEndpoint/continuationCommand/token",
        )
    })
    .and_then(|token| token.parse().ok())
}

fn chips(sections: &Value) -> Vec<Chip> {
    list(sections, "/header/chipCloudRenderer/chips")
        .iter()
        .filter_map(|block| {
            let chip = block.get("chipCloudChipRenderer")?;
            Some(Chip {
                title: text_at(chip, "/text")?,
                page: chip
                    .pointer("/navigationEndpoint/browseEndpoint")
                    .and_then(browse_target)?,
                selected: chip.get("isSelected").and_then(Value::as_bool) == Some(true),
            })
        })
        .collect()
}

pub(crate) fn shelf(block: &Value) -> Option<Shelf> {
    let (title, strapline, more, layout, contents) =
        if let Some(carousel) = block.get("musicCarouselShelfRenderer") {
            let header = "/header/musicCarouselShelfBasicHeaderRenderer";
            let contents = list(carousel, "/contents");
            let rows = contents
                .first()
                .is_some_and(|first| first.get("musicResponsiveListItemRenderer").is_some());
            let head = carousel.pointer(header);
            (
                head.and_then(|head| text_at(head, "/title")),
                head.and_then(|head| text_at(head, "/strapline")),
                head.and_then(|head| {
                    more_page(
                        head,
                        &[
                            "/moreContentButton/buttonRenderer/navigationEndpoint/browseEndpoint",
                            "/title/runs/0/navigationEndpoint/browseEndpoint",
                        ],
                    )
                }),
                if rows { Layout::Rows } else { Layout::Cards },
                contents,
            )
        } else if let Some(grid) = block.get("gridRenderer") {
            (
                text_at(grid, "/header/gridHeaderRenderer/title"),
                None,
                None,
                Layout::Grid,
                list(grid, "/items"),
            )
        } else {
            let listed = block.get("musicShelfRenderer")?;
            (
                text_at(listed, "/title"),
                None,
                more_page(
                    listed,
                    &[
                        "/bottomEndpoint/browseEndpoint",
                        "/title/runs/0/navigationEndpoint/browseEndpoint",
                    ],
                ),
                Layout::List,
                list(listed, "/contents"),
            )
        };
    let items: Vec<_> = contents.iter().filter_map(item).collect();
    (!items.is_empty()).then_some(Shelf {
        title,
        strapline,
        more,
        layout,
        items,
    })
}

fn more_page(holder: &Value, paths: &[&str]) -> Option<BrowseTarget> {
    paths
        .iter()
        .find_map(|path| holder.pointer(path).and_then(browse_target))
}
