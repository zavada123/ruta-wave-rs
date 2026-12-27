import type { Item } from '../bindings';
import { pageOf } from '../catalog/items';

/** The playlist id a card of a playlist stands for, or `null` for anything else. */
export function listOfCard(item: Item): string | null {
  const page = pageOf(item);
  return item.target.kind === 'playlist' && page !== null ? page.browseId.replace(/^VL/, '') : null;
}

/**
 * The lists without those just deleted or given up, which the site may still name for a while.
 */
export function stillListed(
  items: readonly Item[],
  kept: ReadonlyMap<string, boolean>,
  deleted: ReadonlyMap<string, boolean>,
): Item[] {
  return items.filter((item) => {
    const id = listOfCard(item);
    return id === null || (kept.get(id) !== false && deleted.get(id) !== true);
  });
}
