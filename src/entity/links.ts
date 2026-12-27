import type { BrowseTarget, Entity } from '../bindings';

const site = 'https://music.youtube.com';
/** The playlist of liked songs, which has no address of its own. */
const likedSongs = 'VLLM';

export function watchLink(videoId: string): string {
  return `${site}/watch?v=${encodeURIComponent(videoId)}`;
}

export function listLink(playlistId: string): string {
  return `${site}/playlist?list=${encodeURIComponent(playlistId)}`;
}

/** The address of an artist's, a playlist's or a show's page. */
export function pageLink(kind: 'artist' | 'playlist' | 'podcast', browseId: string): string | null {
  switch (kind) {
    case 'artist':
      return `${site}/channel/${encodeURIComponent(browseId)}`;
    case 'playlist':
      return browseId === likedSongs ? null : listLink(browseId.replace(/^VL/, ''));
    case 'podcast':
      return `${site}/browse/${encodeURIComponent(browseId)}`;
  }
}

/** The public address of a page, or `null` when it has none. */
export function shareUrl({ browseId }: BrowseTarget, entity: Entity): string | null {
  if (entity.kind !== 'album') return pageLink(entity.kind, browseId);
  // An album is shared as the list it plays.
  const playlist = entity.header.play?.playlistId ?? null;
  return playlist === null ? null : listLink(playlist);
}
