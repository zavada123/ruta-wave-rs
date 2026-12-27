import { commands, type Item, type LibraryPage, type LibrarySection } from '../bindings';
import type { Source } from '../catalog/pageStore';
import { unseen } from '../catalog/sources';

export interface LibraryRequest {
  readonly section: LibrarySection;
  /** Asks for one of the orders the site offers; `null` for its own. */
  readonly sort: string | null;
}

export const librarySource: Source<LibraryRequest, LibraryPage> = {
  async first({ section, sort }) {
    const reply = await commands.library(section, sort);
    if (reply.kind === 'failed') return reply;
    return { kind: 'loaded', data: reply.page, next: reply.page.continuation ?? null };
  },
  async more(token, data) {
    const reply = await commands.libraryMore(token);
    if (reply.kind === 'failed') return reply;
    const items = unseen(data.items, reply.page.items);
    return {
      kind: 'loaded',
      data: { ...data, items: [...data.items, ...items] },
      next: items.length === 0 ? null : (reply.page.continuation ?? null),
    };
  },
};

/** The one list at the side of the window. */
export const sidebar = 'sidebar';

export const playlistsSource: Source<typeof sidebar, Item[]> = {
  async first() {
    const reply = await commands.sidebarPlaylists();
    if (reply.kind === 'failed') return reply;
    return { kind: 'loaded', data: reply.playlists, next: null };
  },
  // The whole list comes at once.
  more(_token, data) {
    return Promise.resolve({ kind: 'loaded', data, next: null });
  },
};
