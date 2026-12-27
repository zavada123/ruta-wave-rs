import { useMemo, useSyncExternalStore } from 'react';

import type { Item } from '../bindings';
import { pageOf } from '../catalog/items';
import type { PageState, PageStore } from '../catalog/pageStore';
import { usePage } from '../catalog/usePage';
import { sidebar } from '../library/source';
import type { PlaylistEdits } from './edits';

export type SidebarStore = PageStore<typeof sidebar, Item[]>;

/** The account's playlists, with those made here that the site does not list yet. */
export function useSidebarPlaylists(store: SidebarStore, edits: PlaylistEdits): PageState<Item[]> {
  const state = usePage(store, sidebar);
  const made = useSyncExternalStore(edits.subscribe, edits.snapshot);
  return useMemo(() => {
    if (state.status !== 'loaded') return state;
    const listed = new Set(state.data.map((item) => pageOf(item)?.browseId));
    const missing = made.filter((item) => !listed.has(pageOf(item)?.browseId));
    return { ...state, data: [...missing, ...state.data] };
  }, [state, made]);
}
