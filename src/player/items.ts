import type { Item, PlayRequest } from '../bindings';

/** What choosing an item plays, or `null` when it only opens a page. */
export function playRequestOf({ target }: Item): PlayRequest | null {
  switch (target.kind) {
    case 'song':
      return { kind: 'track', videoId: target.videoId, playlistId: target.playlistId ?? null };
    case 'episode':
      return { kind: 'episode', videoId: target.videoId };
    case 'album':
    case 'playlist': {
      const playlistId = target.playlistId ?? null;
      return playlistId === null ? null : { kind: 'list', playlistId };
    }
    case 'artist':
    case 'podcast':
    case 'link':
      return null;
  }
}

/** Tells two requests for the same thing apart from others. */
export function requestKey(request: PlayRequest): string {
  return request.kind === 'list' ? `list:${request.playlistId}` : `video:${request.videoId}`;
}

/** "4:05" or "1:02:03". */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours === 0
    ? `${String(minutes)}:${seconds}`
    : `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`;
}
