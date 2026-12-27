import type { Item } from '../bindings';
import { listLink, pageLink, watchLink } from '../entity/links';

/** The public address of an item, or `null` when it has none. */
export function linkOf({ target }: Item): string | null {
  switch (target.kind) {
    case 'song':
    case 'episode':
      return watchLink(target.videoId);
    case 'album': {
      const playlist = target.playlistId ?? null;
      return playlist === null ? null : listLink(playlist);
    }
    case 'playlist':
      return pageLink('playlist', target.page.browseId);
    case 'artist':
      return pageLink('artist', target.page.browseId);
    case 'podcast':
      return pageLink('podcast', target.page.browseId);
    case 'link':
      return null;
  }
}
