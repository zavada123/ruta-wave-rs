//! Changing the account's playlists and what its library keeps.

use rw_domain::playlist::{PlaylistChanges, PlaylistDraft, PlaylistMove, PlaylistRow};
use rw_domain::{ChannelId, PlaylistId, VideoId};
use rw_innertube::Client;
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, Manager};

use crate::catalog::{ChangeReply, Failure, session};

/// Most tracks one request puts in: as many as the queue ever reports.
const MAX_TRACKS: usize = 500;

/// What an addition made, or why it did not happen.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum AddReply {
    /// Done.
    Added {
        /// The places made; none when the playlist already held everything.
        rows: Vec<PlaylistRow>,
    },
    /// Not done.
    Failed {
        /// Why.
        reason: Failure,
    },
}

/// The playlist that was made, or why there is none to show.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum CreateReply {
    /// Made.
    Created {
        /// Which one it is.
        playlist_id: PlaylistId,
    },
    /// Not known to be made.
    Failed {
        /// Why.
        reason: Failure,
        /// The site may have made it all the same, so asking again could make a second one.
        may_exist: bool,
    },
}

/// Changes what a playlist is called, says and who sees it.
#[tauri::command]
pub(crate) async fn playlist_edit(
    app: AppHandle,
    playlist_id: PlaylistId,
    changes: PlaylistChanges,
) -> ChangeReply {
    // The site refuses a request without any edit.
    if changes == PlaylistChanges::default() {
        return ChangeReply::Done;
    }
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client
            .edit_playlist(&playlist_id, &changes, &session)
            .await?)
    }
    .await;
    outcome.into()
}

/// Deletes a playlist the account made.
#[tauri::command]
pub(crate) async fn playlist_delete(app: AppHandle, playlist_id: PlaylistId) -> ChangeReply {
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client.delete_playlist(&playlist_id, &session).await?)
    }
    .await;
    outcome.into()
}

/// Puts tracks at the end of a playlist.
#[tauri::command]
pub(crate) async fn playlist_add(
    app: AppHandle,
    playlist_id: PlaylistId,
    video_ids: Vec<VideoId>,
) -> AddReply {
    if !(1..=MAX_TRACKS).contains(&video_ids.len()) {
        return AddReply::Failed {
            reason: Failure::Unexpected,
        };
    }
    let client = app.state::<Client>();
    let outcome: Result<Vec<PlaylistRow>, Failure> = async {
        let session = session(&app)?;
        Ok(client
            .add_to_playlist(&playlist_id, &video_ids, &session)
            .await?)
    }
    .await;
    match outcome {
        Ok(rows) => AddReply::Added { rows },
        Err(reason) => AddReply::Failed { reason },
    }
}

/// Takes places out of a playlist.
#[tauri::command]
pub(crate) async fn playlist_remove(
    app: AppHandle,
    playlist_id: PlaylistId,
    rows: Vec<PlaylistRow>,
) -> ChangeReply {
    if !(1..=MAX_TRACKS).contains(&rows.len()) {
        return ChangeReply::Failed {
            reason: Failure::Unexpected,
        };
    }
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client
            .remove_from_playlist(&playlist_id, &rows, &session)
            .await?)
    }
    .await;
    outcome.into()
}

/// Changes the order of a playlist's places.
#[tauri::command]
pub(crate) async fn playlist_move(
    app: AppHandle,
    playlist_id: PlaylistId,
    moves: Vec<PlaylistMove>,
) -> ChangeReply {
    if !(1..=MAX_TRACKS).contains(&moves.len()) {
        return ChangeReply::Failed {
            reason: Failure::Unexpected,
        };
    }
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client
            .move_in_playlist(&playlist_id, &moves, &session)
            .await?)
    }
    .await;
    outcome.into()
}

/// Makes a playlist.
#[tauri::command]
pub(crate) async fn playlist_create(app: AppHandle, draft: PlaylistDraft) -> CreateReply {
    let failed = |reason| CreateReply::Failed {
        reason,
        may_exist: false,
    };
    if draft.video_ids.len() > MAX_TRACKS {
        return failed(Failure::Unexpected);
    }
    let session = match session(&app) {
        Ok(session) => session,
        Err(reason) => return failed(reason),
    };
    match app
        .state::<Client>()
        .create_playlist(&draft, &session)
        .await
    {
        Ok(playlist_id) => CreateReply::Created { playlist_id },
        Err(error) => CreateReply::Failed {
            may_exist: error.outcome_unknown(),
            reason: error.into(),
        },
    }
}

/// Follows an artist or a channel, or stops.
#[tauri::command]
pub(crate) async fn set_subscribed(
    app: AppHandle,
    channel_id: ChannelId,
    subscribed: bool,
) -> ChangeReply {
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client
            .set_subscribed(&channel_id, subscribed, &session)
            .await?)
    }
    .await;
    outcome.into()
}

/// Keeps an album, a playlist or a show in the library, or gives it up.
#[tauri::command]
pub(crate) async fn set_saved(app: AppHandle, playlist_id: PlaylistId, saved: bool) -> ChangeReply {
    let client = app.state::<Client>();
    let outcome: Result<(), Failure> = async {
        let session = session(&app)?;
        Ok(client.set_saved(&playlist_id, saved, &session).await?)
    }
    .await;
    outcome.into()
}
