import { Play } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';

import { isBlocked, useBlocklist } from '../blocked/blocklist';
import type { QueueEntry, TrackDetails } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { ChipRow } from '../catalog/ChipRow';
import { useOpen } from '../catalog/open';
import type { PageState } from '../catalog/pageStore';
import { Empty } from '../catalog/states';
import { DRAG, writeDrag } from '../drag/payload';
import { useDropTarget, useRowDrop } from '../drag/useDropTarget';
import { useContextMenu, type MenuAnchor } from '../menu/context';
import { MoreButton } from '../menu/MoreButton';
import { anchorUnder } from '../menu/place';
import { Popup } from '../menu/Popup';
import { usePlaylistPrompts } from '../playlists/context';
import { usePickedKey } from '../usePickedKey';
import { usePlayer, usePlayerStore } from './context';
import { itemOfEntry } from './items';
import { PanelSkeleton } from './Panel';
import { RowRating } from './RowRating';
import { PlayMark } from './PlayMark';
import { t } from '../i18n';

/** Keeps the queue: in a new playlist, or in one there is. */
function SaveQueue(): ReactElement {
  const queue = usePlayer((snapshot) => snapshot.queue);
  const playlists = usePlaylistPrompts();
  const [at, setAt] = useState<MenuAnchor | null>(null);
  const videoIds = queue.entries.map((entry) => entry.videoId);
  return (
    <>
      <button
        type="button"
        className="pill queue-save"
        aria-label={t('Зберегти чергу як плейлист')}
        title={t('Зберегти чергу як плейлист')}
        aria-haspopup="menu"
        onClick={(event) => {
          const anchor = anchorUnder(event.currentTarget, event.detail === 0);
          setAt((current) => (current === null ? anchor : null));
        }}
      >
        {t('Зберегти')}
      </button>
      {at !== null && (
        <Popup
          label={t('Зберегти чергу')}
          at={at}
          onClose={() => {
            setAt(null);
          }}
          choices={[
            {
              key: 'new',
              label: t('Новий плейлист…'),
              run: () => {
                playlists.create(videoIds);
              },
            },
            {
              key: 'add',
              label: t('Додати до плейлиста…'),
              run: () => {
                playlists.addTo(videoIds, at);
              },
            },
          ]}
        />
      )}
    </>
  );
}

/** Where the queue plays from. */
function Source({
  state,
}: {
  readonly state: PageState<TrackDetails> | null;
}): ReactElement | null {
  const open = useOpen();
  if (state?.status === 'loading') {
    return <span className="bone queue-name-bone" aria-hidden />;
  }
  const details = state?.status === 'loaded' ? state.data : null;
  const name = details?.playingFrom ?? null;
  if (name === null) return null;
  const source = details?.source ?? null;
  return (
    <div className="queue-source">
      <p className="queue-caption">{t('Грає з')}</p>
      {source === null ? (
        <p className="queue-name">{name}</p>
      ) : (
        <button
          type="button"
          className="queue-name text-button"
          onClick={() => {
            open(source, name);
          }}
        >
          {name}
        </button>
      )}
    </div>
  );
}

/** Other selections for the radio that follows the track. */
function Selections({
  state,
}: {
  readonly state: PageState<TrackDetails> | null;
}): ReactElement | null {
  const store = usePlayerStore();
  const chips = state?.status === 'loaded' ? state.data.chips : [];
  if (chips.length === 0) return null;
  return (
    <ChipRow
      chips={chips.map((chip) => ({
        title: chip.title,
        selected: chip.selected,
        // The track starts again, followed by the other selection.
        onSelect: () => {
          const view = store.snapshot().view;
          const song = view?.song ?? null;
          if (song === null || view?.ad === true) return;
          store.start(
            { kind: 'track', videoId: song.videoId, playlistId: chip.playlistId },
            { title: song.title, subtitle: song.artist, artwork: song.artwork ?? null },
          );
        },
      }))}
    />
  );
}

/** One click picks a row, two play it. */
function QueueRow({
  entry,
  index,
  picked,
  locked,
  onPick,
}: {
  readonly entry: QueueEntry;
  /** Where the row stands in the page's queue. */
  readonly index: number;
  readonly picked: boolean;
  /** The queue cannot be changed now. */
  readonly locked: boolean;
  readonly onPick: () => void;
}): ReactElement {
  const store = usePlayerStore();
  const paused = usePlayer((snapshot) => snapshot.view?.paused !== false);
  function play(): void {
    store.command({ kind: 'jump', index, videoId: entry.videoId });
  }
  function remove(): void {
    store.command({ kind: 'remove', index, videoId: entry.videoId });
  }
  // The playing row can be neither removed nor moved: the page would skip.
  const current = entry.selected;
  const removable = !current && !locked;
  usePickedKey('Enter', picked, play);
  usePickedKey('Delete', picked && removable, remove);
  // Ctrl+Alt with an arrow moves the picked row, as in the original.
  useEffect(() => {
    if (!picked || locked || entry.selected) return undefined;
    function onMove(event: globalThis.KeyboardEvent): void {
      if (!event.ctrlKey || !event.altKey || event.defaultPrevented) return;
      const up = event.key === 'ArrowUp';
      if (!up && event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (up && index === 0) return;
      store.move(index, entry.videoId, up ? index - 1 : index + 1);
    }
    window.addEventListener('keydown', onMove, true);
    return () => {
      window.removeEventListener('keydown', onMove, true);
    };
  });
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Delete' && !event.repeat && removable) {
      event.preventDefault();
      remove();
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    play();
  }
  const openMenu = useContextMenu();
  // Rows of the queue change places; the playing one stays where it is.
  const drop = useRowDrop(
    DRAG.queued,
    locked
      ? undefined
      : ({ queued }, after) => {
          if (queued === null) return;
          const at = after ? index + 1 : index;
          const to = at > queued.index ? at - 1 : at;
          if (to !== queued.index) store.move(queued.index, queued.videoId, to);
        },
  );
  const subject = {
    item: itemOfEntry(entry),
    place: 'queueRow',
    ...(!current && {
      remove,
      playNext: () => {
        store.command({ kind: 'playNext', index, videoId: entry.videoId });
      },
    }),
  } as const;
  const action = current ? (paused ? t('Відтворити') : t('Пауза')) : t('Відтворити');
  const blocked = isBlocked(useBlocklist().list, subject.item);
  return (
    <li
      className="track"
      data-density="compact"
      data-blocked={blocked || undefined}
      data-selected={picked}
      data-drop={drop.line ?? undefined}
      draggable
      onDragStart={(event) => {
        const { videoId } = entry;
        writeDrag(event.dataTransfer, {
          videoIds: [videoId],
          list: null,
          rows: null,
          queued: current || locked ? null : { index, videoId },
        });
      }}
      {...drop.handlers}
      aria-current={current ? 'true' : undefined}
      onContextMenu={(event) => {
        openMenu(subject, event);
      }}
    >
      <Artwork src={entry.artwork ?? null} round={false}>
        {current && <PlayMark state={paused ? 'paused' : 'playing'} />}
        <button
          type="button"
          className="play-art"
          aria-label={`${action}: ${entry.title}`}
          onClick={() => {
            if (current) store.command({ kind: 'toggle' });
            else play();
          }}
        >
          {!current && <Play aria-hidden />}
        </button>
      </Artwork>
      <span className="track-text">
        <span className="title" title={entry.title}>
          {entry.title}
        </span>
        <span className="track-byline">{entry.artist}</span>
      </span>
      {(entry.length ?? null) !== null && <span className="track-duration">{entry.length}</span>}
      <button
        type="button"
        className="play-cover"
        aria-label={entry.title}
        aria-pressed={picked}
        onClick={onPick}
        onDoubleClick={play}
        onKeyDown={onKeyDown}
      />
      <span className="row-actions">
        <RowRating title={entry.title} videoId={entry.videoId} told={null} />
        <MoreButton subject={subject} />
      </span>
    </li>
  );
}

function QueueList(): ReactElement {
  const queue = usePlayer((snapshot) => snapshot.queue);
  const [picked, setPicked] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const current = queue.entries.findIndex((entry) => entry.selected);
  const store = usePlayerStore();
  const locked = usePlayer((snapshot) => snapshot.view?.ad === true);
  // Tracks dragged from elsewhere join the end of the queue.
  const drop = useDropTarget(
    (kinds) => !locked && kinds.includes(DRAG.any) && !kinds.includes(DRAG.queued),
    (drag) => {
      store.enqueueDrag(drag, false);
    },
  );

  // The current track stays in the middle as the queue moves on.
  useEffect(() => {
    const element = list.current;
    const row = element?.querySelector<HTMLElement>('[aria-current="true"]') ?? null;
    if (element === null || row === null) return;
    const still = !shown.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    shown.current = true;
    element.scrollTo({
      top: row.offsetTop - (element.clientHeight - row.offsetHeight) / 2,
      behavior: still ? 'auto' : 'smooth',
    });
  }, [current, queue.offset]);

  // Esc lets go of the picked row before it closes the page.
  useEffect(() => {
    if (picked === null) return;
    function onEscape(event: globalThis.KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setPicked(null);
    }
    window.addEventListener('keydown', onEscape, { capture: true });
    return () => {
      window.removeEventListener('keydown', onEscape, { capture: true });
    };
  }, [picked]);

  return (
    <div className="queue-scroll" ref={list} data-over={drop.over || undefined} {...drop.handlers}>
      <ol className="rows" aria-label={t('Черга')}>
        {queue.entries.map((entry, position) => {
          const index = queue.offset + position;
          const key = `${String(index)}-${entry.videoId}`;
          return (
            <QueueRow
              key={key}
              entry={entry}
              index={index}
              picked={picked === key}
              locked={locked}
              onPick={() => {
                setPicked(key);
              }}
            />
          );
        })}
      </ol>
    </div>
  );
}

export function UpNext({
  state,
}: {
  readonly state: PageState<TrackDetails> | null;
}): ReactElement {
  const empty = usePlayer((snapshot) => snapshot.queue.entries.length === 0);
  return (
    <>
      <div className="queue-head">
        <Source state={state} />
        {!empty && <SaveQueue />}
      </div>
      <Selections state={state} />
      {!empty ? (
        <QueueList />
      ) : state?.status === 'loading' ? (
        <PanelSkeleton />
      ) : (
        <Empty
          title={t('Ваша черга порожня')}
          message={t('Увімкніть пісню або скористайтеся «Грати наступним» чи «Додати до черги».')}
        />
      )}
    </>
  );
}
