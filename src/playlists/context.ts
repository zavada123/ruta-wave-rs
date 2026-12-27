import { createContext, useContext } from 'react';

import type { PlaylistMove, VideoId } from '../bindings';
import type { Reorder } from '../entity/rows';
import type { Choices } from '../library/choices';
import type { MenuAnchor } from '../menu/context';
import type { ListView, Removal } from './edits';
import type { Ownership } from './ownership';
import type { Details } from './PlaylistDialog';

/** A list of the side, as deleting it or giving it up needs it. */
export interface ListedPlaylist {
  readonly browseId: string;
  readonly playlistId: string;
  readonly title: string;
}

export interface PlaylistPrompts {
  /** Offers the account's playlists to put tracks in. */
  readonly addTo: (videoIds: readonly string[], at: MenuAnchor) => void;
  /**
   * Deletes one's own list, after asking, or gives another's up; from the `key` that is asked
   * about too.
   */
  readonly removeList: (list: ListedPlaylist, from: 'menu' | 'key') => void;
  /** What was deleted, so that lists stop naming it. */
  readonly deletions: Choices;
  readonly ownership: Ownership;
  /** Asks what one's own playlist is to be called instead. */
  readonly editDetails: (playlistId: string, details: Details) => void;
  /** Takes rows out of one's own playlist, in the order they stand in it. */
  readonly removeTracks: (playlistId: string, going: readonly Removal[], view: ListView) => void;
  /** Puts a suggested track at the end of one's own playlist. */
  readonly append: (
    playlistId: string,
    videoId: VideoId,
    added: (setVideoId: string | null) => void,
  ) => void;
  /** Changes the order of rows of one's own playlist. */
  readonly moveTracks: (
    playlistId: string,
    reorder: Reorder,
    apply: (moves: readonly PlaylistMove[]) => void,
  ) => void;
  /** Puts songs dropped on a list of the side into it; on the liked songs they are liked. */
  readonly dropSongs: (list: ListedPlaylist, videoIds: readonly VideoId[]) => void;
  /** Asks what a new playlist is to be called; it starts with these tracks. */
  readonly create: (videoIds: readonly string[]) => void;
  /** Keeps a list in the library or gives it up, with `said` to be told and able to undo. */
  readonly keep: (
    playlistId: string,
    saved: boolean,
    how: { readonly said?: boolean; readonly podcast?: boolean },
  ) => void;
  /** What was kept or given up, for buttons that show it. */
  readonly saves: Choices;
  /** Follows an artist or stops. */
  readonly follow: (channelId: string, followed: boolean) => void;
  /** Who was followed or left, for buttons that show it. */
  readonly follows: Choices;
}

export const PlaylistPromptsContext = createContext<PlaylistPrompts | null>(null);

export function usePlaylistPrompts(): PlaylistPrompts {
  const prompts = useContext(PlaylistPromptsContext);
  if (prompts === null) throw new Error('no playlist host above this component');
  return prompts;
}
