import { Ban, Square, SquareCheck } from 'lucide-react';
import type { KeyboardEvent, ReactElement } from 'react';

import type { Item, Rank, Trend } from '../bindings';
import { isBlocked, useBlocklist } from '../blocked/blocklist';
import { DRAG, dragOf, writeDrag, type Drag } from '../drag/payload';
import { useRowDrop } from '../drag/useDropTarget';
import type { MenuSubject } from '../menu/actions';
import { useContextMenu } from '../menu/context';
import { MoreButton } from '../menu/MoreButton';
import { playRequestOf } from '../player/items';
import { usePlayerStore } from '../player/context';
import { PlayButton, PlayMark, useIndicator, type Indicator } from '../player/PlayMark';
import { LikedMark, RowRating } from '../player/RowRating';
import { clickOf, type Click } from '../selection/selection';
import { usePickedKey } from '../usePickedKey';
import { Artwork, Explicit } from './Artwork';
import { CreditLink, CreditList } from './Credits';
import { byline, pageOf, type RowDensity } from './items';
import { OpenButton } from './OpenButton';
import { t } from '../i18n';

const trends: Readonly<Record<Trend, { readonly mark: string; readonly label: string }>> = {
  up: { mark: '▲', label: t('Зростає') },
  down: { mark: '▼', label: t('Падає') },
  same: { mark: '–', label: t('Без змін') },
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
  /** Which row of the list it is. */
  readonly key: string;
  readonly selected: boolean;
  /** The one of the picked rows that Enter acts on. */
  readonly current: boolean;
  readonly onSelect: (click: Click) => void;
  /** The Delete key, where the list lets a row be taken out. */
  readonly onDelete?: () => void;
}

interface Props {
  readonly item: Item;
  readonly density: RowDensity;
  readonly selection?: RowSelection;
  /** `false` for an album whose tracks have no pictures, so that no empty squares show. */
  readonly art?: boolean;
  /** A button of the list's own, at the end of the row. */
  readonly action?: ReactElement;
  /** What the row's menu knows about the list, when it is not a plain one. */
  readonly menu?: Omit<MenuSubject, 'item'>;
  /** What dragging the row carries, when it is more than the row itself. */
  readonly drag?: () => Drag | null;
  /** Lets rows of the same list be put before or after this one. */
  readonly onReorder?: ((drag: Drag, after: boolean) => void) | undefined;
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
  usePickedKey('Enter', selection.current && item.available, play);
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Delete' && selection.onDelete !== undefined) {
      event.preventDefault();
      selection.onDelete();
      return;
    }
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
      onClick={(event) => {
        selection.onSelect(clickOf(event));
      }}
      onDoubleClick={(event) => {
        if (clickOf(event) === 'only') play();
      }}
      onKeyDown={onKeyDown}
    />
  );
}

/** Picks a row with the mouse alone, without Ctrl. */
function PickButton({
  title,
  selection,
}: {
  readonly title: string;
  readonly selection: RowSelection;
}): ReactElement {
  const Icon = selection.selected ? SquareCheck : Square;
  return (
    <button
      type="button"
      className="icon row-rate"
      aria-label={t('Вибрати: {title}', { title })}
      title={t('Вибрати')}
      aria-pressed={selection.selected}
      onClick={() => {
        selection.onSelect('toggle');
      }}
    >
      <Icon aria-hidden />
    </button>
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

const plain: Omit<MenuSubject, 'item'> = { place: 'plain' };

export function Row({
  item,
  density,
  selection,
  art = true,
  action,
  menu = plain,
  drag,
  onReorder,
}: Props): ReactElement {
  const openMenu = useContextMenu();
  const drop = useRowDrop(DRAG.rows, onReorder);
  const subject = { item, ...menu };
  const rank = item.rank ?? null;
  const line = byline(item, density);
  const duration = item.duration ?? null;
  const state = useIndicator(item);
  const page = pageOf(item);
  const playable = playRequestOf(item) !== null && item.available;
  const blocked = isBlocked(useBlocklist().list, item);
  // Where the row's own click does not play, a button over its picture does.
  const hover = playable && (selection !== undefined || page !== null);
  return (
    <li
      className="track"
      data-key={selection?.key}
      data-density={rank === null ? density : 'numbered'}
      data-unavailable={!item.available}
      data-current={state !== 'idle' || undefined}
      data-blocked={blocked || undefined}
      data-selected={selection?.selected === true}
      data-art={art}
      data-drop={drop.line ?? undefined}
      draggable={dragOf(item) !== null}
      onDragStart={(event) => {
        const carried = drag ? drag() : dragOf(item);
        if (carried === null) event.preventDefault();
        else writeDrag(event.dataTransfer, carried);
      }}
      {...drop.handlers}
      onContextMenu={(event) => {
        openMenu(subject, event);
      }}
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
      {item.target.kind === 'song' && (
        <LikedMark videoId={item.target.videoId} told={item.rating ?? null} />
      )}
      {blocked && <Ban className="blocked-mark" role="img" aria-label={t('У чорному списку')} />}
      {duration !== null && <span className="track-duration">{duration}</span>}
      {selection !== undefined ? (
        <SelectButton item={item} selection={selection} />
      ) : page !== null ? (
        <OpenButton page={page} title={item.title} />
      ) : (
        playable && <PlayButton item={item} place="cover" state={state} />
      )}
      <span className="row-actions">
        {selection !== undefined && <PickButton title={item.title} selection={selection} />}
        {item.target.kind === 'song' && (
          <RowRating title={item.title} videoId={item.target.videoId} told={item.rating ?? null} />
        )}
        <MoreButton subject={subject} />
      </span>
      {action}
    </li>
  );
}
