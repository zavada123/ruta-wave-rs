import type { Item } from '../bindings';

/** The rows without the one at this place of the playlist. */
export function without(rows: readonly Item[], setVideoId: string): Item[] {
  return rows.filter((row) => row.setVideoId !== setVideoId);
}

/** The rows with this one back in front of the row that followed it, or at the end. */
export function inFrontOf(rows: readonly Item[], row: Item, successor: string | null): Item[] {
  const rest = rows.filter((other) => other.setVideoId !== row.setVideoId);
  const at = successor === null ? -1 : rest.findIndex((other) => other.setVideoId === successor);
  return at === -1 ? [...rest, row] : rest.toSpliced(at, 0, row);
}
