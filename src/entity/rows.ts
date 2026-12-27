import type { Item, PlaylistMove } from '../bindings';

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

export interface Reorder {
  readonly moves: PlaylistMove[];
  /** Puts them back; absent when a row that followed one of them is not loaded. */
  readonly back: PlaylistMove[] | null;
}

/**
 * How the rows at `moving` become one block, in list order, in front of the row at `before` (or
 * at the end). `null` when nothing would change, or where the end is not loaded yet.
 */
export function reorderOf(
  rows: readonly Item[],
  moving: readonly string[],
  before: string | null,
  complete: boolean,
): Reorder | null {
  const places = rows.flatMap(({ setVideoId }) => setVideoId ?? []);
  const taken = places.filter((place) => moving.includes(place));
  const at = before === null ? places.length : places.indexOf(before);
  if (taken.length === 0 || at === -1) return null;
  const anchor = places.slice(at).find((place) => !moving.includes(place)) ?? null;
  if (anchor === null && !complete) return null;
  const rest = places.filter((place) => !moving.includes(place));
  const after = rest.toSpliced(anchor === null ? rest.length : rest.indexOf(anchor), 0, ...taken);
  if (after.every((place, index) => place === places[index])) return null;
  // From the last up: each goes in front of one that is already where it was.
  const back = taken.toReversed().map((setVideoId) => ({
    setVideoId,
    successor: places[places.indexOf(setVideoId) + 1] ?? null,
  }));
  return {
    moves: taken.map((setVideoId) => ({ setVideoId, successor: anchor })),
    back: complete || back.every(({ successor }) => successor !== null) ? back : null,
  };
}

/** The rows after the moves, made one at a time as the site makes them. */
export function moved(rows: readonly Item[], moves: readonly PlaylistMove[]): Item[] {
  return moves.reduce<Item[]>(
    (left, { setVideoId, successor }) => {
      const row = left.find((other) => other.setVideoId === setVideoId);
      return row === undefined ? left : inFrontOf(left, row, successor ?? null);
    },
    [...rows],
  );
}
