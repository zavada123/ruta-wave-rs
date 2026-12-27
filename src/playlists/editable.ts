import type { Item } from '../bindings';
import { likedBrowseId } from '../library/liked';

/** A list tracks can be put in. */
export interface EditablePlaylist {
  readonly playlistId: string;
  readonly title: string;
}

/** Lists the site makes itself, which nobody owns. */
const NEVER_OWNED: readonly string[] = ['VLRDCLAK', 'VLOLAK5uy', 'VLRD'];

/**
 * The lists of the side of the window that may take tracks. Whose a list is cannot be told
 * from there: the site refuses one that is another's.
 */
export function editableOf(items: readonly Item[]): EditablePlaylist[] {
  return items.flatMap(({ target, title }) => {
    if (target.kind !== 'playlist') return [];
    const { browseId } = target.page;
    if (browseId === likedBrowseId || NEVER_OWNED.some((prefix) => browseId.startsWith(prefix))) {
      return [];
    }
    return [{ playlistId: target.playlistId ?? browseId.replace(/^VL/, ''), title }];
  });
}
