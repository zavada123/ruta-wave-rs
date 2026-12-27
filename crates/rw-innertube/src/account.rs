//! Who is signed in, and the channels the account can act as.

use reqwest::Url;
use rw_domain::PageId;
use rw_domain::account::{Account, Identities, Identity};
use rw_domain::artwork::image_url;
use serde_json::Value;

use crate::json::{list, string, text_at};

/// The answer of `account/account_menu`: its head names who is in use.
pub(crate) fn account(answer: &Value) -> Option<Account> {
    let header = answer.pointer(
        "/actions/0/openPopupAction/popup/multiPageMenuRenderer/header/activeAccountHeaderRenderer",
    )?;
    Some(Account {
        name: text_at(header, "/accountName")?,
        handle: text_at(header, "/channelHandle"),
        avatar: photo(header),
    })
}

/// The answer of the account switcher. Entries of another Google account, and ones that do
/// not say clearly whom they stand for, are left out; nothing is guessed.
pub(crate) fn identities(answer: &Value) -> Identities {
    let items = every(answer, "accountItem");
    let read: Vec<Identity> = items.iter().filter_map(|item| identity(item)).collect();
    let complete = read.len() == items.len();
    let mut identities: Vec<Identity> = Vec::new();
    for identity in read {
        if !identities
            .iter()
            .any(|other| other.page_id == identity.page_id)
        {
            identities.push(identity);
        }
    }
    identities.sort_by_key(|identity| identity.page_id.is_some());
    Identities {
        list: identities,
        complete,
    }
}

fn identity(item: &Value) -> Option<Identity> {
    let name = text_at(item, "/accountName")?;
    // Each address that would switch to this entry says whom it switches to; all must agree,
    // and on the Google account that is signed in here.
    let mut channel: Option<Option<String>> = None;
    for address in every(item, "signinUrl") {
        let address = Url::parse("https://music.youtube.com")
            .ok()?
            .join(address.as_str()?)
            .ok()?;
        let said = |key: &str| {
            address
                .query_pairs()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value.into_owned())
        };
        if said("authuser").as_deref() != Some("0") {
            return None;
        }
        let page_id = said("pageid");
        if channel.as_ref().is_some_and(|other| *other != page_id) {
            return None;
        }
        channel = Some(page_id);
    }
    let page_id = match channel? {
        Some(number) => Some(number.parse::<PageId>().ok()?),
        // A channel's entry without its number must not pass for the personal profile.
        None if !every(item, "pageIdToken").is_empty() => return None,
        None => None,
    };
    Some(Identity {
        name,
        avatar: photo(item),
        page_id,
    })
}

/// The largest of the pictures of `accountPhoto`.
fn photo(value: &Value) -> Option<String> {
    let largest = list(value, "/accountPhoto/thumbnails").last()?;
    image_url(string(largest, "/url")?)
}

/// Every value under `key`, at any depth, in an order that does not change.
fn every<'a>(value: &'a Value, key: &str) -> Vec<&'a Value> {
    fn walk<'a>(value: &'a Value, key: &str, found: &mut Vec<&'a Value>) {
        match value {
            Value::Object(fields) => {
                found.extend(fields.get(key));
                for field in fields.values() {
                    walk(field, key, found);
                }
            }
            Value::Array(items) => {
                for item in items {
                    walk(item, key, found);
                }
            }
            _ => {}
        }
    }
    let mut found = Vec::new();
    walk(value, key, &mut found);
    found
}

#[cfg(test)]
mod tests {
    use rw_domain::PageId;
    use serde_json::{Value, json};

    use super::{account, identities};

    const PERSONAL: &str = "/signin?action_handle_signin=true&authuser=0&next=%2F";

    fn brand(number: &str) -> String {
        format!("/signin?authuser=0&pageid={number}&next=%2F")
    }

    fn entry(name: &str, address: &str, channel: bool) -> Value {
        let mut tokens = vec![json!({ "accountSigninToken": { "signinUrl": address } })];
        if channel {
            tokens.push(json!({ "pageIdToken": { "pageId": "x" } }));
        }
        json!({ "accountItem": {
            "accountName": { "runs": [{ "text": name }] },
            "accountPhoto": { "thumbnails": [
                { "url": "https://yt3.ggpht.com/small" },
                { "url": "//yt3.ggpht.com/large" },
            ] },
            "serviceEndpoint": { "selectActiveIdentityEndpoint": { "supportedTokens": tokens } },
        } })
    }

    fn names(entries: &[Value]) -> (Vec<String>, bool) {
        let read = identities(&json!({ "a": entries }));
        let names = read.list.into_iter().map(|one| one.name).collect();
        (names, read.complete)
    }

    #[test]
    fn the_personal_profile_comes_first_and_channels_as_listed() {
        let read = identities(&json!({ "a": [
            entry("Second", &brand("222"), true),
            entry("Person", PERSONAL, false),
            entry("First", &brand("111"), true),
        ] }));
        let listed: Vec<(&str, Option<&str>)> = read
            .list
            .iter()
            .map(|one| (one.name.as_str(), one.page_id.as_ref().map(PageId::as_str)))
            .collect();
        assert_eq!(
            listed,
            [
                ("Person", None),
                ("Second", Some("222")),
                ("First", Some("111"))
            ]
        );
        assert_eq!(
            read.list.first().and_then(|one| one.avatar.as_deref()),
            Some("https://yt3.ggpht.com/large")
        );
        assert!(read.complete);
    }

    #[test]
    fn an_entry_that_is_not_clear_is_left_out_and_the_list_counts_as_partial() {
        for unclear in [
            // A channel without its number, another Google account, no account, not a number.
            entry("x", PERSONAL, true),
            entry("x", "/signin?authuser=1", false),
            entry("x", "/signin", false),
            entry("x", &brand("12a"), true),
            entry("x", &brand("12%0A"), true),
            entry("", PERSONAL, false),
            json!({ "accountItem": {
                "accountName": { "simpleText": "x" },
                "a": { "signinUrl": "/s?authuser=0&pageid=42" },
                "b": { "signinUrl": "/s?authuser=0&pageid=43" },
            } }),
            json!({ "accountItem": { "accountName": { "simpleText": "x" } } }),
        ] {
            let listed = names(&[entry("Person", PERSONAL, false), unclear.clone()]);
            assert_eq!(listed, (vec!["Person".to_owned()], false), "{unclear}");
        }
    }

    #[test]
    fn the_same_channel_is_listed_once() {
        let listed = names(&[
            entry("First", &brand("77"), true),
            entry("Again", &brand("77"), true),
        ]);
        assert_eq!(listed, (vec!["First".to_owned()], true));
        assert_eq!(names(&[]), (Vec::new(), true));
    }

    #[test]
    fn the_menu_names_who_is_in_use() {
        let menu = json!({ "actions": [{ "openPopupAction": { "popup": {
            "multiPageMenuRenderer": { "header": { "activeAccountHeaderRenderer": {
                "accountName": { "runs": [{ "text": "Марія" }] },
                "channelHandle": { "simpleText": "@maria" },
                "accountPhoto": { "thumbnails": [{ "url": "https://evil.example/a" }] },
            } } },
        } } }] });
        let read = account(&menu).unwrap();
        assert_eq!(read.name, "Марія");
        assert_eq!(read.handle.as_deref(), Some("@maria"));
        assert_eq!(read.avatar, None);
        assert_eq!(account(&json!({ "actions": [] })), None);
    }
}
