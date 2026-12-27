//! Changing the account's own playlists.

use rw_domain::playlist::{PlaylistChanges, PlaylistDraft, PlaylistMove, PlaylistRow, Privacy};
use rw_domain::{ChannelId, PlaylistId, VideoId};
use serde_json::{Value, json};

use crate::client::{Client, Credentials, Error};
use crate::json::{list, string};

/// The liked songs, which are filled by liking and cannot be edited.
const LIKED: &str = "LM";

impl Client {
    /// Makes a playlist and says which it is.
    ///
    /// # Errors
    ///
    /// See [`Error`]. The playlist may exist after an [`Error::outcome_unknown`].
    pub async fn create_playlist(
        &self,
        draft: &PlaylistDraft,
        credentials: &Credentials,
    ) -> Result<PlaylistId, Error> {
        let answer = self
            .change("playlist/create", creation(draft), credentials)
            .await?;
        string(&answer, "/playlistId")
            .and_then(|id| id.parse().ok())
            .ok_or(Error::Unreadable)
    }

    /// Deletes a playlist the account made, for good.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unavailable` for a list that cannot be edited.
    pub async fn delete_playlist(
        &self,
        playlist: &PlaylistId,
        credentials: &Credentials,
    ) -> Result<(), Error> {
        let body = json!({ "playlistId": editable(playlist)? });
        self.change("playlist/delete", body, credentials).await?;
        Ok(())
    }

    /// Puts tracks at the end of a playlist, leaving out those it already holds. Answers
    /// with the places it made: none when there was nothing new.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unavailable` for a list that cannot be edited.
    pub async fn add_to_playlist(
        &self,
        playlist: &PlaylistId,
        videos: &[VideoId],
        credentials: &Credentials,
    ) -> Result<Vec<PlaylistRow>, Error> {
        let actions = videos.iter().map(addition).collect();
        let answer = self.edit(playlist, actions, credentials).await?;
        Ok(added(&answer))
    }

    /// Renames a playlist, rewrites what it says about itself or changes who sees it.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unavailable` for a list that cannot be edited.
    pub async fn edit_playlist(
        &self,
        playlist: &PlaylistId,
        changes: &PlaylistChanges,
        credentials: &Credentials,
    ) -> Result<(), Error> {
        self.edit(playlist, rewriting(changes), credentials).await?;
        Ok(())
    }

    /// Takes places out of a playlist.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unavailable` for a list that cannot be edited.
    pub async fn remove_from_playlist(
        &self,
        playlist: &PlaylistId,
        rows: &[PlaylistRow],
        credentials: &Credentials,
    ) -> Result<(), Error> {
        let actions = rows.iter().map(removal).collect();
        self.edit(playlist, actions, credentials).await?;
        Ok(())
    }

    /// Changes the order of places, one after another.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unavailable` for a list that cannot be edited.
    pub async fn move_in_playlist(
        &self,
        playlist: &PlaylistId,
        moves: &[PlaylistMove],
        credentials: &Credentials,
    ) -> Result<(), Error> {
        let actions = moves.iter().map(reorder).collect();
        self.edit(playlist, actions, credentials).await?;
        Ok(())
    }

    /// Keeps a list in the library, or gives it up. An album or a show is kept as a list.
    ///
    /// # Errors
    ///
    /// See [`Error`]; `Unavailable` for the liked songs.
    pub async fn set_saved(
        &self,
        playlist: &PlaylistId,
        saved: bool,
        credentials: &Credentials,
    ) -> Result<(), Error> {
        let endpoint = if saved {
            "like/like"
        } else {
            "like/removelike"
        };
        let body = json!({ "target": { "playlistId": editable(playlist)? } });
        self.change(endpoint, body, credentials).await?;
        Ok(())
    }

    /// Follows an artist or a channel, or stops.
    ///
    /// # Errors
    ///
    /// See [`Error`].
    pub async fn set_subscribed(
        &self,
        channel: &ChannelId,
        subscribed: bool,
        credentials: &Credentials,
    ) -> Result<(), Error> {
        let endpoint = if subscribed {
            "subscription/subscribe"
        } else {
            "subscription/unsubscribe"
        };
        let body = json!({ "channelIds": [channel.as_str()] });
        self.change(endpoint, body, credentials).await?;
        Ok(())
    }

    /// All the edits go in one request, in order.
    async fn edit(
        &self,
        playlist: &PlaylistId,
        actions: Vec<Value>,
        credentials: &Credentials,
    ) -> Result<Value, Error> {
        let id = editable(playlist)?;
        let body = json!({ "playlistId": id, "actions": actions });
        let answer = self
            .change("browse/edit_playlist", body, credentials)
            .await?;
        if string(&answer, "/status") == Some("STATUS_SUCCEEDED") {
            Ok(answer)
        } else {
            Err(Error::Unreadable)
        }
    }
}

/// The id the site edits by: a page's id without its `VL`.
pub(crate) fn editable(playlist: &PlaylistId) -> Result<&str, Error> {
    let id = playlist.as_str();
    let id = id.strip_prefix("VL").unwrap_or(id);
    if id.is_empty() || id == LIKED {
        Err(Error::Unavailable)
    } else {
        Ok(id)
    }
}

pub(crate) fn creation(draft: &PlaylistDraft) -> Value {
    let privacy = wire(draft.privacy);
    let mut body = json!({
        "title": draft.title.as_str(),
        "description": draft.description.as_str(),
        "privacyStatus": privacy,
    });
    if !draft.video_ids.is_empty()
        && let Some(object) = body.as_object_mut()
    {
        let ids: Vec<&str> = draft.video_ids.iter().map(VideoId::as_str).collect();
        object.insert("videoIds".to_owned(), json!(ids));
    }
    body
}

pub(crate) fn rewriting(changes: &PlaylistChanges) -> Vec<Value> {
    let title = changes.title.as_ref().map(
        |title| json!({ "action": "ACTION_SET_PLAYLIST_NAME", "playlistName": title.as_str() }),
    );
    let description = changes.description.as_ref().map(|words| {
        json!({
            "action": "ACTION_SET_PLAYLIST_DESCRIPTION",
            "playlistDescription": words.as_str(),
        })
    });
    let seen = changes.privacy.map(|privacy| {
        json!({ "action": "ACTION_SET_PLAYLIST_PRIVACY", "playlistPrivacy": wire(privacy) })
    });
    [title, description, seen].into_iter().flatten().collect()
}

fn wire(privacy: Privacy) -> &'static str {
    match privacy {
        Privacy::Public => "PUBLIC",
        Privacy::Unlisted => "UNLISTED",
        Privacy::Private => "PRIVATE",
    }
}

pub(crate) fn addition(video: &VideoId) -> Value {
    json!({
        "action": "ACTION_ADD_VIDEO",
        "addedVideoId": video.as_str(),
        "dedupeOption": "DEDUPE_OPTION_SKIP",
    })
}

pub(crate) fn removal(row: &PlaylistRow) -> Value {
    json!({
        "action": "ACTION_REMOVE_VIDEO",
        "setVideoId": row.set_video_id.as_str(),
        "removedVideoId": row.video_id.as_str(),
    })
}

pub(crate) fn reorder(step: &PlaylistMove) -> Value {
    let (action, place) = ("ACTION_MOVE_VIDEO_BEFORE", step.set_video_id.as_str());
    // Without a successor the place goes to the end.
    match &step.successor {
        Some(successor) => json!({
            "action": action,
            "setVideoId": place,
            "movedSetVideoIdSuccessor": successor.as_str(),
        }),
        None => json!({ "action": action, "setVideoId": place }),
    }
}

/// The places an addition made.
pub(crate) fn added(answer: &Value) -> Vec<PlaylistRow> {
    list(answer, "/playlistEditResults")
        .iter()
        .filter_map(|result| {
            let video = string(result, "/playlistEditVideoAddedResultData/videoId")?;
            let place = string(result, "/playlistEditVideoAddedResultData/setVideoId")?;
            PlaylistRow::try_from((video, place)).ok()
        })
        .collect()
}
