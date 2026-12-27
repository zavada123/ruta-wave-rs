//! The account menu, and which of the account's profiles the app acts as.

use std::sync::{Mutex, PoisonError};

use rw_domain::PageId;
use rw_domain::account::{Account, Identity};
use rw_innertube::{Client, Credentials};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::catalog::Failure;
use crate::{auth, memory, player};

const FILE: &str = "account.json";

/// A brand channel chosen instead of the personal profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BrandChannel {
    page_id: PageId,
    /// Kept to name the channel should it disappear from the account.
    name: String,
}

#[derive(Default, Serialize, Deserialize)]
struct Kept {
    channel: Option<BrandChannel>,
}

struct Chosen(Mutex<Option<BrandChannel>>);

/// What the account menu shows.
#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountMenu {
    /// Who is in use, unless it could not be read.
    account: Option<Account>,
    failure: Option<Failure>,
    /// The personal profile and the channels; empty when the list could not be read.
    identities: Vec<Identity>,
    /// The channel in use; `None` for the personal profile.
    active: Option<PageId>,
    /// The name of a chosen channel that the account no longer has. The personal profile is
    /// in use now, which the person has to be told.
    lost: Option<String>,
}

/// Takes up the channel chosen at an earlier launch.
pub(crate) fn restore(app: &AppHandle) {
    let kept: Kept = memory::read(app, FILE);
    player::act_as(
        app,
        kept.channel.as_ref().map(|channel| channel.page_id.clone()),
    );
    app.manage(Chosen(Mutex::new(kept.channel)));
}

fn chosen(app: &AppHandle) -> Option<BrandChannel> {
    let chosen = app.state::<Chosen>();
    let chosen = chosen.0.lock().unwrap_or_else(PoisonError::into_inner);
    chosen.clone()
}

/// The channel that requests are made as.
pub(crate) fn page_id(app: &AppHandle) -> Option<PageId> {
    chosen(app).map(|channel| channel.page_id)
}

/// Acts as `channel` from now on, or as the personal profile. Answers whether that will
/// still be so at the next launch.
fn choose(app: &AppHandle, channel: Option<BrandChannel>) -> bool {
    let page_id = channel.as_ref().map(|channel| channel.page_id.clone());
    player::act_as(app, page_id);
    let written = memory::write(
        app,
        FILE,
        &Kept {
            channel: channel.clone(),
        },
    );
    let chosen = app.state::<Chosen>();
    *chosen.0.lock().unwrap_or_else(PoisonError::into_inner) = channel;
    written.is_ok()
}

/// Goes back to the personal profile, as when the session ends or another one begins.
pub(crate) fn forget(app: &AppHandle) {
    if chosen(app).is_some() {
        // A choice that stays in the file is checked against the account's list anyway.
        let _kept = choose(app, None);
    }
}

/// Who is in use, for the settings window.
#[derive(Debug, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum AccountInfo {
    SignedOut,
    Loaded {
        account: Account,
    },
    /// Signed in, and who it is could not be read.
    Failed,
}

/// Who is told that the sign-in is no longer accepted.
#[derive(Default)]
pub(crate) struct Expiry(Mutex<Option<Channel<()>>>);

/// The page says how to tell it that the sign-in is no longer accepted.
#[tauri::command]
pub(crate) async fn expiry_subscribe(
    expired: Channel<()>,
    state: State<'_, Expiry>,
) -> Result<(), ()> {
    *state.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(expired);
    Ok(())
}

/// The site refused `refused` as not signed in. Unless it was replaced since, the page is
/// told to ask the person to sign in again.
pub(crate) fn rejected(app: &AppHandle, refused: &Credentials) {
    let in_use = auth::session(app).ok().flatten();
    if !in_use.is_some_and(|session| session.same_session(refused)) {
        return;
    }
    let expiry = app.state::<Expiry>();
    let page = expiry.0.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(page) = page.as_ref() {
        // A page on its way out has nothing to ask.
        let _gone = page.send(());
    }
}

/// Who is in use. Unlike the menu, it changes nothing about which profile that is.
#[tauri::command]
pub(crate) async fn account_info(app: AppHandle) -> AccountInfo {
    match auth::credentials(&app) {
        Ok(None) => AccountInfo::SignedOut,
        Ok(Some(credentials)) => app
            .state::<Client>()
            .account(&credentials)
            .await
            .map_or(AccountInfo::Failed, |account| AccountInfo::Loaded {
                account,
            }),
        Err(_) => AccountInfo::Failed,
    }
}

/// Who is in use and whom the account can act as.
#[tauri::command]
pub(crate) async fn account_menu(app: AppHandle) -> AccountMenu {
    let mut menu = AccountMenu {
        account: None,
        failure: None,
        identities: Vec::new(),
        active: page_id(&app),
        lost: None,
    };
    let Ok(Some(session)) = auth::session(&app) else {
        menu.failure = Some(Failure::SessionEnded);
        return menu;
    };
    let client = app.state::<Client>();
    // A failed, empty or partial list proves nothing about a channel that is not on it.
    if let Ok(listed) = client.identities(&session).await {
        if let Some(channel) = chosen(&app)
            && listed.complete
            && !listed.list.is_empty()
            && !listed
                .list
                .iter()
                .any(|identity| identity.page_id.as_ref() == Some(&channel.page_id))
        {
            // The old player goes first: its track must not play on as someone else.
            let _gone = player::reset(&app);
            let _kept = choose(&app, None);
            menu.active = None;
            menu.lost = Some(channel.name);
        }
        menu.identities = listed.list;
    }
    match client
        .account(&session.acting_as(menu.active.clone()))
        .await
    {
        Ok(account) => menu.account = Some(account),
        Err(error) => menu.failure = Some(error.into()),
    }
    menu
}

/// Changes the profile or channel the app acts as. The interface starts over after it.
#[tauri::command]
pub(crate) async fn account_switch(app: AppHandle, channel: Option<BrandChannel>) -> bool {
    // The old player goes first: its track must not play on as someone else.
    if player::reset(&app).is_err() {
        return false;
    }
    app.state::<Client>().forget();
    choose(&app, channel)
}
