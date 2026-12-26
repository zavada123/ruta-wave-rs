import type { BrowseTarget, Entity } from '../bindings';

const site = 'https://music.youtube.com';
/** The playlist of liked songs, which has no address of its own. */
const likedSongs = 'VLLM';

/** The public address of a page, or `null` when it has none. */
export function shareUrl({ browseId }: BrowseTarget, entity: Entity): string | null {
  switch (entity.kind) {
    case 'artist':
      return `${site}/channel/${encodeURIComponent(browseId)}`;
    case 'album': {
      const playlist = entity.header.play?.playlistId ?? null;
      return playlist === null ? null : `${site}/playlist?list=${encodeURIComponent(playlist)}`;
    }
    case 'playlist':
      return browseId === likedSongs
        ? null
        : `${site}/playlist?list=${encodeURIComponent(browseId.replace(/^VL/, ''))}`;
    case 'podcast':
      return `${site}/browse/${encodeURIComponent(browseId)}`;
  }
}
