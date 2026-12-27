import { createContext, useContext } from 'react';

import type { PlaylistRow } from '../bindings';
import type { Choices } from '../library/choices';
import type { MenuAnchor } from '../menu/context';
import type { ListView } from './edits';

export interface PlaylistPrompts {
  /** Offers the account's playlists to put tracks in. */
  readonly addTo: (videoIds: readonly string[], at: MenuAnchor) => void;
  /** Takes a row out of one's own playlist; `successor` is the place that follows it. */
  readonly removeTrack: (
    playlistId: string,
    row: PlaylistRow,
    successor: string | null,
    view: ListView,
  ) => void;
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
