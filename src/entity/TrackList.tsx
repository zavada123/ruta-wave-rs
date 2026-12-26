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
}

/** A list to pick from: one click selects a row, two play it. */
export function TrackList({ items, density, art, filter }: Props): ReactElement {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <ul className="rows">
      {items.map((item, index) => {
        const key = itemKey(item, index);
        if (!matches(item, filter)) return null;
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
            }}
          />
        );
      })}
    </ul>
  );
}
