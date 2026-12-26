import type { Item, PlayRequest, Watch } from '../bindings';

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
      return playlistId === null ? null : { kind: 'list', playlistId, params: null };
    }
    case 'artist':
    case 'podcast':
    case 'link':
      return null;
  }
}

/** What a play, shuffle or radio button of a page starts. */
export function requestOfWatch(watch: Watch | null | undefined): PlayRequest | null {
  if (watch === null || watch === undefined) return null;
  const playlistId = watch.playlistId ?? null;
  const videoId = watch.videoId ?? null;
  if (videoId !== null) return { kind: 'track', videoId, playlistId };
  return playlistId === null ? null : { kind: 'list', playlistId, params: watch.params ?? null };
}

/** Tells two requests for the same thing apart from others. */
export function requestKey(request: PlayRequest): string {
  return request.kind === 'list'
    ? `list:${request.playlistId}:${request.params ?? ''}`
    : `video:${request.videoId}`;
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
