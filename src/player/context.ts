import { createContext, useContext, useSyncExternalStore } from 'react';

import type { PlayerSnapshot, PlayerStore } from './store';

export const PlayerContext = createContext<PlayerStore | null>(null);

export function usePlayerStore(): PlayerStore {
  const store = useContext(PlayerContext);
  if (store === null) throw new Error('no player above this component');
  return store;
}

/** One value out of the player's state; the component renders again only when it changes. */
export function usePlayer<T extends string | number | boolean | object | null>(
  select: (snapshot: PlayerSnapshot) => T,
): T {
  const store = usePlayerStore();
  return useSyncExternalStore(store.subscribe, () => select(store.snapshot()));
}
