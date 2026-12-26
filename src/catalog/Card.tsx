import type { ReactElement } from 'react';

import type { Item } from '../bindings';
import { Artwork, Explicit } from './Artwork';

export function Card({ item }: { readonly item: Item }): ReactElement {
  const artist = item.target.kind === 'artist';
  const subtitle = item.subtitle ?? null;
  return (
    <li className="card-item" data-artist={artist}>
      <Artwork src={item.thumbnail ?? null} round={artist} />
      <span className="title-line">
        <span className="title" title={item.title}>
          {item.title}
        </span>
        {item.explicit && <Explicit />}
      </span>
      {subtitle !== null && <span className="card-subtitle">{subtitle}</span>}
    </li>
  );
}
