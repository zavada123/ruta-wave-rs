import { useEffect, type KeyboardEvent, type ReactElement } from 'react';

import type { Item, Rank, Trend } from '../bindings';
import { playRequestOf } from '../player/items';
import { usePlayerStore } from '../player/context';
import { PlayButton, PlayMark, useIndicator, type Indicator } from '../player/PlayMark';
import { Artwork, Explicit } from './Artwork';
import { CreditLink, CreditList } from './Credits';
import { byline, pageOf, type RowDensity } from './items';
import { OpenButton } from './OpenButton';

const trends: Readonly<Record<Trend, { readonly mark: string; readonly label: string }>> = {
  up: { mark: '▲', label: 'Піднялася' },
  down: { mark: '▼', label: 'Опустилася' },
  same: { mark: '–', label: 'Без змін' },
};

/** A place in a chart or a number on an album; the play button sits here without a picture. */
function RankColumn({
  rank,
  children,
}: {
  readonly rank: Rank;
  readonly children: ReactElement | null;
}): ReactElement {
  const trend = rank.trend ?? null;
  return (
    <span className="rank">
      {rank.position}
      {trend !== null && (
        <span
          className="trend"
          data-trend={trend}
          role="img"
          aria-label={trends[trend].label}
          title={trends[trend].label}
        >
          {trends[trend].mark}
        </span>
      )}
      {children}
    </span>
  );
}

/** A row's part in a list that is picked from: one click selects, two play. */
export interface RowSelection {
  readonly selected: boolean;
  readonly onSelect: () => void;
}

interface Props {
  readonly item: Item;
  readonly density: RowDensity;
  readonly selection?: RowSelection;
  /** `false` for an album whose tracks have no pictures, so that no empty squares show. */
  readonly art?: boolean;
}

function SelectButton({
  item,
  selection,
}: {
  readonly item: Item;
  readonly selection: RowSelection;
}): ReactElement {
  const store = usePlayerStore();
  function play(): void {
    if (item.available) store.play(item);
  }
  // A click leaves no focus on the row (see useNativeFeel), so Enter is read from the page.
  const picked = selection.selected && item.available;
  useEffect(() => {
    if (!picked) return;
    function onEnter(event: globalThis.KeyboardEvent): void {
      if (event.key !== 'Enter' || event.repeat || event.target !== document.body) return;
      event.preventDefault();
      store.play(item);
    }
    window.addEventListener('keydown', onEnter);
    return () => {
      window.removeEventListener('keydown', onEnter);
    };
  }, [picked, item, store]);
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    play();
  }
  return (
    <button
      type="button"
      className="play-cover"
      aria-label={item.title}
      aria-pressed={selection.selected}
      onClick={selection.onSelect}
      onDoubleClick={play}
      onKeyDown={onKeyDown}
    />
  );
}

function hoverPlay(item: Item, state: Indicator): ReactElement {
  return (
    <>
      {state !== 'idle' && <PlayMark state={state} />}
      <PlayButton item={item} place="art" state={state} />
    </>
  );
}

export function Row({ item, density, selection, art = true }: Props): ReactElement {
  const rank = item.rank ?? null;
  const line = byline(item, density);
  const duration = item.duration ?? null;
  const state = useIndicator(item);
  const page = pageOf(item);
  const playable = playRequestOf(item) !== null && item.available;
  // Where the row's own click does not play, a button over its picture does.
  const hover = playable && (selection !== undefined || page !== null);
  return (
    <li
      className="track"
      data-density={rank === null ? density : 'numbered'}
      data-unavailable={!item.available}
      data-selected={selection?.selected === true}
      data-art={art}
    >
      {rank !== null && (
        <RankColumn rank={rank}>{hover && !art ? hoverPlay(item, state) : null}</RankColumn>
      )}
      {art && (
        <Artwork src={item.thumbnail ?? null} round={item.target.kind === 'artist'}>
          {hover ? hoverPlay(item, state) : playable && <PlayMark state={state} />}
        </Artwork>
      )}
      <span className="track-text">
        <span className="title-line">
          <span className="title" title={item.title}>
            {item.title}
          </span>
          {item.explicit && <Explicit />}
        </span>
        {item.artists.length > 0 ? (
          <span className="track-byline">
            <CreditList credits={item.artists} />
          </span>
        ) : (
          line !== null && <span className="track-byline">{line}</span>
        )}
      </span>
      {density === 'detailed' && (
        <span className="track-album">{item.album && <CreditLink credit={item.album} />}</span>
      )}
      {duration !== null && <span className="track-duration">{duration}</span>}
      {selection !== undefined ? (
        <SelectButton item={item} selection={selection} />
      ) : page !== null ? (
        <OpenButton page={page} title={item.title} />
      ) : (
        playable && <PlayButton item={item} place="cover" state={state} />
      )}
    </li>
  );
}
