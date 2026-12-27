import type { Item, VideoId } from '../bindings';
import { listLink, watchLink } from '../entity/links';

/** A list dragged by its card: without its tracks. */
export type DraggedList =
  | { readonly kind: 'playlist'; readonly playlistId: string }
  | { readonly kind: 'album'; readonly browseId: string };

/** What a row or a card carries while it is dragged. */
export interface Drag {
  readonly videoIds: readonly VideoId[];
  readonly list: DraggedList | null;
  /** Rows of one's own playlist, by their places there: what a reorder moves. */
  readonly rows: { readonly playlistId: string; readonly setVideoIds: readonly string[] } | null;
  /** A row of the queue. */
  readonly queued: { readonly index: number; readonly videoId: VideoId } | null;
}

/**
 * The kinds a drag says it has. Until the drop only these names can be read, so each thing a
 * target asks about has one of its own.
 */
export const DRAG = {
  any: 'application/x-rutawave',
  songs: 'application/x-rutawave-songs',
  rows: 'application/x-rutawave-rows',
  queued: 'application/x-rutawave-queued',
} as const;

export const MOST_DRAGGED = 500;

const nothing: Drag = { videoIds: [], list: null, rows: null, queued: null };

export function songsDrag(videoIds: readonly VideoId[]): Drag | null {
  if (videoIds.length === 0) return null;
  return { ...nothing, videoIds: videoIds.slice(0, MOST_DRAGGED) };
}

/** What dragging an item by itself carries; `null` for what cannot be dragged. */
export function dragOf({ target, available }: Item): Drag | null {
  if (!available) return null;
  switch (target.kind) {
    case 'song':
    case 'episode':
      return songsDrag([target.videoId]);
    case 'playlist': {
      const playlistId = target.playlistId ?? target.page.browseId.replace(/^VL/, '');
      return { ...nothing, list: { kind: 'playlist', playlistId } };
    }
    case 'album': {
      const playlistId = target.playlistId ?? null;
      return {
        ...nothing,
        list:
          playlistId === null
            ? { kind: 'album', browseId: target.page.browseId }
            : { kind: 'playlist', playlistId },
      };
    }
    case 'artist':
    case 'podcast':
    case 'link':
      return null;
  }
}

/** The address another program gets. */
function addressOf({ videoIds, list }: Drag): string {
  if (list?.kind === 'playlist') return listLink(list.playlistId);
  if (list?.kind === 'album') return `https://music.youtube.com/browse/${list.browseId}`;
  const [first] = videoIds;
  return first === undefined ? 'https://music.youtube.com' : watchLink(first);
}

export function writeDrag(transfer: DataTransfer, drag: Drag): void {
  const address = addressOf(drag);
  transfer.setData(DRAG.any, JSON.stringify(drag));
  if (drag.videoIds.length > 0) transfer.setData(DRAG.songs, '');
  if (drag.rows !== null) transfer.setData(DRAG.rows, '');
  if (drag.queued !== null) transfer.setData(DRAG.queued, '');
  transfer.setData('text/uri-list', address);
  transfer.setData('text/plain', address);
  transfer.effectAllowed = 'copyMove';
}

const ID = /^[A-Za-z0-9_-]{1,200}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

function isIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= MOST_DRAGGED && value.every(isId);
}

function listIn(value: unknown): DraggedList | null {
  if (!isRecord(value)) return null;
  const { kind, playlistId, browseId } = value;
  if (kind === 'playlist' && isId(playlistId)) return { kind, playlistId };
  return kind === 'album' && isId(browseId) ? { kind, browseId } : null;
}

function rowsIn(value: unknown): Drag['rows'] {
  if (!isRecord(value)) return null;
  const { playlistId, setVideoIds } = value;
  return isId(playlistId) && isIds(setVideoIds) ? { playlistId, setVideoIds } : null;
}

function queuedIn(value: unknown): Drag['queued'] {
  if (!isRecord(value)) return null;
  const { index, videoId } = value;
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return null;
  return isId(videoId) ? { index, videoId } : null;
}

/** A drop is input like any other: another program can name its data as ours. */
export function parseDrag(text: string): Drag | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || !isIds(value['videoIds'])) return null;
  return {
    videoIds: value['videoIds'],
    list: listIn(value['list']),
    rows: rowsIn(value['rows']),
    queued: queuedIn(value['queued']),
  };
}
