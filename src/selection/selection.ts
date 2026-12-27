/**
 * Rows picked in a list, kept by key and not by place, so that paging and removals never move
 * the pick onto other rows. The rules are the original's.
 */
export interface Selection {
  readonly keys: ReadonlySet<string>;
  /** The fixed end of a range. */
  readonly anchor: string | null;
  /** The end of a range that moves: what Enter acts on. */
  readonly cursor: string | null;
}

export const nothing: Selection = { keys: new Set(), anchor: null, cursor: null };

/** What a press on a row does to the pick: with Ctrl it adds or takes, with Shift it spans. */
export type Click = 'only' | 'toggle' | 'extend';

export function clickOf(event: {
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}): Click {
  if (event.shiftKey) return 'extend';
  return event.ctrlKey || event.metaKey ? 'toggle' : 'only';
}

function only(key: string): Selection {
  return { keys: new Set([key]), anchor: key, cursor: key };
}

/** The rows from the anchor to `key`, both ends taken; without an anchor, `key` alone. */
function extended(selection: Selection, key: string, order: readonly string[]): Selection {
  const { anchor } = selection;
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const to = order.indexOf(key);
  if (from === -1 || to === -1) return only(key);
  const span = order.slice(Math.min(from, to), Math.max(from, to) + 1);
  return { keys: new Set(span), anchor, cursor: key };
}

export function clicked(
  selection: Selection,
  key: string,
  click: Click,
  order: readonly string[],
): Selection {
  if (click === 'extend') return extended(selection, key, order);
  if (click === 'only') return only(key);
  const keys = new Set(selection.keys);
  if (!keys.delete(key)) keys.add(key);
  return { keys, anchor: key, cursor: key };
}

/**
 * The cursor one row up or down, without wrapping: a plain step picks the new row alone, a step
 * with Shift spans from the anchor. Without a cursor it lands on the first or the last row.
 */
export function moved(
  selection: Selection,
  up: boolean,
  extending: boolean,
  order: readonly string[],
): Selection {
  const at = selection.cursor === null ? -1 : order.indexOf(selection.cursor);
  const to = at === -1 ? (up ? order.length - 1 : 0) : at + (up ? -1 : 1);
  const next = order[Math.min(Math.max(to, 0), order.length - 1)];
  if (next === undefined) return selection;
  return extending && at !== -1 ? extended(selection, next, order) : only(next);
}

export function everything(order: readonly string[]): Selection {
  return { keys: new Set(order), anchor: order[0] ?? null, cursor: order.at(-1) ?? null };
}
