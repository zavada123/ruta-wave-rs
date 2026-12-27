import { useRef, type ReactElement } from 'react';

import type { Item } from '../bindings';
import { itemKey, type RowDensity } from '../catalog/items';
import { Row } from '../catalog/Row';
import { SelectionBar } from '../selection/SelectionBar';
import { useListSelection } from '../selection/useListSelection';
import { matches } from './filter';

interface Props {
  readonly items: readonly Item[];
  readonly density: RowDensity;
  /** `false` for an album whose tracks have no pictures. */
  readonly art: boolean;
  readonly filter: string;
  /** Present for one's own playlist, whose tracks can be taken out. */
  readonly onRemove?: ((items: readonly Item[]) => void) | undefined;
}

/** A list to pick from: one click selects a row, two play it. */
export function TrackList({ items, density, art, filter, onRemove }: Props): ReactElement {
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
  const selection = useListSelection(
    list,
    shown.map(({ key }) => key),
    { remove: onRemove && take },
  );
  const picked = shown.filter(({ key }) => selection.isPicked(key)).map(({ item }) => item);
  return (
    <div className="track-list" ref={list}>
      <SelectionBar
        tracks={picked}
        remove={
          picked.some(removable)
            ? {
                help: 'Видалити з плейлиста',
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
