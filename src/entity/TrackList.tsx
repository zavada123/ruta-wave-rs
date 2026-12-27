import { useState, type ReactElement } from 'react';

import type { Item } from '../bindings';
import { itemKey, type RowDensity } from '../catalog/items';
import { Row } from '../catalog/Row';
import { matches } from './filter';

interface Props {
  readonly items: readonly Item[];
  readonly density: RowDensity;
  /** `false` for an album whose tracks have no pictures. */
  readonly art: boolean;
  readonly filter: string;
  /** Present for one's own playlist, whose tracks can be taken out. */
  readonly onRemove?: ((item: Item) => void) | undefined;
}

/** A list to pick from: one click selects a row, two play it. */
export function TrackList({ items, density, art, filter, onRemove }: Props): ReactElement {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <ul className="rows">
      {items.map((item, index) => {
        const key = itemKey(item, index);
        if (!matches(item, filter)) return null;
        const remove =
          onRemove === undefined || (item.setVideoId ?? null) === null
            ? undefined
            : () => {
                onRemove(item);
              };
        return (
          <Row
            key={key}
            item={item}
            density={density}
            art={art}
            selection={{
              selected: selected === key,
              onSelect: () => {
                setSelected(key);
              },
              ...(remove && { onDelete: remove }),
            }}
            {...(remove && { menu: { place: 'ownPlaylistRow', remove } })}
          />
        );
      })}
    </ul>
  );
}
