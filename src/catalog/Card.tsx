import type { ReactElement } from 'react';

import type { Item } from '../bindings';
import { dragOf, writeDrag } from '../drag/payload';
import { useContextMenu } from '../menu/context';
import { MoreButton } from '../menu/MoreButton';
import { playRequestOf } from '../player/items';
import { PlayButton, PlayMark, useIndicator } from '../player/PlayMark';
import { Artwork, Explicit } from './Artwork';
import { LinkedLine } from './Credits';
import { pageOf } from './items';
import { OpenButton } from './OpenButton';

export function Card({ item }: { readonly item: Item }): ReactElement {
  const openMenu = useContextMenu();
  const subject = { item, place: 'plain' } as const;
  const artist = item.target.kind === 'artist';
  const page = pageOf(item);
  const track = page === null;
  const list = !track && playRequestOf(item) !== null;
  const state = useIndicator(item);
  const subtitle = item.subtitle ?? null;
  const credits = [...item.artists, ...(item.album ? [item.album] : [])];
  const drag = dragOf(item);
  return (
    <li
      className="card-item"
      data-artist={artist}
      data-track={track}
      data-unavailable={!item.available}
      draggable={drag !== null}
      onDragStart={(event) => {
        if (drag !== null) writeDrag(event.dataTransfer, drag);
      }}
      onContextMenu={(event) => {
        openMenu(subject, event);
      }}
    >
      <Artwork src={item.thumbnail ?? null} round={artist}>
        {(track || state !== 'idle') && <PlayMark state={state} />}
        {list && <PlayButton item={item} place="corner" state={state} />}
      </Artwork>
      <span className="title-line">
        <span className="title" title={item.title}>
          {item.title}
        </span>
        {item.explicit && <Explicit />}
      </span>
      {subtitle !== null && (
        <span className="card-subtitle">
          <LinkedLine line={subtitle} credits={credits} />
        </span>
      )}
      {track && item.available && <PlayButton item={item} place="cover" state={state} />}
      {page !== null && <OpenButton page={page} title={item.title} />}
      {item.target.kind !== 'link' && <MoreButton subject={subject} className="card-more" />}
    </li>
  );
}
