import { createContext, useContext } from 'react';

import type { MenuAnchor } from '../menu/context';

export interface PlaylistPrompts {
  /** Offers the account's playlists to put tracks in. */
  readonly addTo: (videoIds: readonly string[], at: MenuAnchor) => void;
  /** Asks what a new playlist is to be called; it starts with these tracks. */
  readonly create: (videoIds: readonly string[]) => void;
}

export const PlaylistPromptsContext = createContext<PlaylistPrompts | null>(null);

export function usePlaylistPrompts(): PlaylistPrompts {
  const prompts = useContext(PlaylistPromptsContext);
  if (prompts === null) throw new Error('no playlist host above this component');
  return prompts;
}
