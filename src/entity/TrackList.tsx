import { useRef, type ReactElement } from 'react';

import type { Item } from '../bindings';
import { songsDrag, type Drag } from '../drag/payload';
import { itemKey, type RowDensity } from '../catalog/items';
import { Row } from '../catalog/Row';
import { SelectionBar } from '../selection/SelectionBar';
import { songsOf } from '../selection/songs';
import { useListSelection } from '../selection/useListSelection';
import { matches } from './filter';
import { t } from '../i18n';

interface Props {
  readonly items: readonly Item[];
  readonly density: RowDensity;
  /** `false` for an album whose tracks have no pictures. */
  readonly art: boolean;
  readonly filter: string;
  /** A button of the list's own on each row. */
  readonly action?: ((item: Item) => ReactElement) | undefined;
  /** Present for one's own playlist, whose tracks can be taken out. */
  readonly onRemove?: ((items: readonly Item[]) => void) | undefined;
  /** Present where rows of one's own playlist can be dragged to other places. */
  readonly reorder?:
    | {
        readonly playlistId: string;
        /** `before` is the place the rows are to stand in front of; `null` is the end. */
        readonly move: (moving: readonly string[], before: string | null) => void;
      }
    | undefined;
}

/** A list to pick from: one click selects a row, two play it. */
export function TrackList({
  items,
  density,
  art,
  filter,
  action,
  onRemove,
  reorder,
}: Props): ReactElement {
  const shown = items
    .map((item, index) => ({ item, key: itemKey(item, index) }))
    .filter(({ item }) => matches(item, filter));
  /** Only a row with a place of its own can be taken out. */
  const removable = (item: Item): boolean =>
    onRemove !== undefined && (item.setVideoId ?? null) !== null;
  function take(keys: readonly string[]): void {
    const chosen = shown.filter(({ key, item }) => keys.includes(key) && removable(item));
    if (chosen.length > 0) onRemove?.(chosen.map(({ item }) => item));
  }
  const list = useRef<HTMLDivElement>(null);
  /** Takes the picked rows one place up or down. */
  function step(keys: readonly string[], up: boolean): void {
    const chosen = shown.filter(({ key }) => keys.includes(key));
    const places = chosen.flatMap(({ item }) => item.setVideoId ?? []);
    const indexes = chosen.map(({ item }) => items.indexOf(item));
    // In front of the row above the first, or of the second one below the last.
    const at = up ? Math.min(...indexes) - 1 : Math.max(...indexes) + 2;
    if (places.length === 0 || at < 0 || at > items.length) return;
    reorder?.move(places, items[at]?.setVideoId ?? null);
  }
  const selection = useListSelection(
    list,
    shown.map(({ key }) => key),
    { remove: onRemove && take, move: reorder && step },
  );
  const picked = shown.filter(({ key }) => selection.isPicked(key)).map(({ item }) => item);
  /** A picked row takes the whole pick with it. */
  function dragging(item: Item, key: string): Drag | null {
    const taken = selection.isPicked(key) ? picked : [item];
    const songs = songsDrag(songsOf(taken));
    if (songs === null || !reorder) return songs;
    const setVideoIds = taken.flatMap(({ setVideoId }) => setVideoId ?? []);
    return setVideoIds.length === 0
      ? songs
      : { ...songs, rows: { playlistId: reorder.playlistId, setVideoIds } };
  }
  /** Rows of this list dropped before or after the one at `index` of it. */
  function dropped(index: number): ((drag: Drag, after: boolean) => void) | undefined {
    if (!reorder) return undefined;
    return ({ rows }, after) => {
      if (rows?.playlistId !== reorder.playlistId) return;
      const before = items[after ? index + 1 : index]?.setVideoId ?? null;
      reorder.move(rows.setVideoIds, before);
    };
  }
  return (
    <div className="track-list" ref={list}>
      <SelectionBar
        tracks={picked}
        remove={
          picked.some(removable)
            ? {
                help: t('Видалити з плейлиста'),
                run: () => {
                  take(selection.picked);
                  selection.clear();
                },
              }
            : undefined
        }
        onClear={selection.clear}
      />
      <ul className="rows">
        {shown.map(({ item, key }) => {
          // With a pick of several, Delete on one of them takes them all.
          const together = selection.isPicked(key) ? selection.picked : [key];
          const remove = removable(item)
            ? () => {
                take(together);
              }
            : undefined;
          return (
            <Row
              key={key}
              item={item}
              drag={() => dragging(item, key)}
              {...(action && { action: action(item) })}
              onReorder={dropped(items.indexOf(item))}
              density={density}
              art={art}
              selection={{
                key,
                selected: selection.isPicked(key),
                current: selection.cursor === key,
                onSelect: (click) => {
                  selection.click(key, click);
                },
                ...(remove && { onDelete: remove }),
              }}
              {...(removable(item) && {
                menu: {
                  place: 'ownPlaylistRow',
                  remove: () => {
                    onRemove?.([item]);
                  },
                },
              })}
            />
          );
        })}
      </ul>
    </div>
  );
}
