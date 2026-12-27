import type { Item } from '../bindings';
import { pageOf } from '../catalog/items';
import type { Words } from './choices';
import { likedBrowseId } from './liked';

/** What the library keeps something as, and whether it does; `null` where it cannot. */
export interface Keeping {
  readonly playlistId: string;
  readonly saved: boolean;
}

/** Lists that cannot be kept: the liked songs, the episodes set aside and radios. */
function unkeepable(browseId: string): boolean {
  return (
    browseId === likedBrowseId ||
    browseId.startsWith('VLSE') ||
    (browseId.startsWith('VLRD') && !browseId.startsWith('VLRDCLAK'))
  );
}

/** Lists the site makes, which are never the account's own: giving one up only unkeeps it. */
function neverOwn(browseId: string): boolean {
  return browseId.startsWith('VLRDCLAK') || browseId.startsWith('VLOLAK5uy');
}

/**
 * What a card can offer. `listed` are the lists at the side and `albums` the library's, as far
 * as they are known.
 */
export function keepingOf(
  item: Item,
  listed: readonly Item[],
  albums: readonly Item[],
  chosen: ReadonlyMap<string, boolean>,
): Keeping | null {
  const { target } = item;
  const has = (items: readonly Item[], browseId: string): boolean =>
    items.some((one) => pageOf(one)?.browseId === browseId);
  if (target.kind === 'album') {
    const playlistId = target.playlistId ?? null;
    if (playlistId === null) return null;
    return { playlistId, saved: chosen.get(playlistId) ?? has(albums, target.page.browseId) };
  }
  if (target.kind !== 'playlist' || unkeepable(target.page.browseId)) return null;
  const { browseId } = target.page;
  const playlistId = browseId.replace(/^VL/, '');
  const saved = chosen.get(playlistId) ?? has(listed, browseId);
  // A playlist at the side may be the account's own, which is deleted and not given up.
  return saved && !neverOwn(browseId) && !chosen.has(playlistId) ? null : { playlistId, saved };
}

export const keepingWords: Words = {
  taken: (saved) => (saved ? 'Збережено в бібліотеку' : 'Прибрано з бібліотеки'),
  refused: 'Не вдалося оновити бібліотеку',
};

export const followingWords: Words = {
  taken: (followed) => (followed ? 'Ви підписалися' : 'Ви відписалися'),
  refused: 'Не вдалося оновити підписку',
};
