import {
  ChevronDown,
  ChevronUp,
  ListMusic,
  LoaderCircle,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useRef, useState, type ReactElement, useSyncExternalStore } from 'react';

import type { Command, QueueEntry, Repeat as RepeatMode } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { CreditLink, CreditList } from '../catalog/Credits';
import { DRAG } from '../drag/payload';
import { useDropTarget } from '../drag/useDropTarget';
import { useContextMenu } from '../menu/context';
import type { MenuSubject } from '../menu/actions';
import { MoreButton } from '../menu/MoreButton';
import type { PlayerTab } from '../navigation';
import { usePlayer, usePlayerStore } from './context';
import { formatTime, itemOfChosen, itemOfSong } from './items';
import { ProgressLine } from './ProgressLine';
import { RatingButtons } from './RatingButtons';
import { hasNoLyrics, useCurrentDetails, type TrackStores } from './tracks';
import { VolumeControl } from './VolumeControl';
import { t } from '../i18n';

/** Below this the bar has no room for the time, the repeat and the shuffle. */
const narrowQuery = '(width < 900px)';

function watchNarrow(changed: () => void): () => void {
  const media = window.matchMedia(narrowQuery);
  media.addEventListener('change', changed);
  return () => {
    media.removeEventListener('change', changed);
  };
}

const repeatTitles: Readonly<Record<RepeatMode, string>> = {
  off: t('Повтор: вимкнено'),
  all: t('Повтор: усі'),
  one: t('Повтор: один'),
};

function BarButton({
  label,
  command,
  pressed,
  disabled = false,
  children,
}: {
  readonly label: string;
  readonly command: Command;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly children: ReactElement;
}): ReactElement {
  const store = usePlayerStore();
  return (
    <button
      type="button"
      className="icon"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={() => {
        store.command(command);
      }}
    >
      {children}
    </button>
  );
}

function Time(): ReactElement {
  const elapsed = usePlayer((snapshot) => snapshot.view?.elapsedMs ?? 0);
  const duration = usePlayer((snapshot) => snapshot.view?.song?.durationMs ?? 0);
  const [remaining, setRemaining] = useState(false);
  const end = remaining ? `-${formatTime(duration - elapsed)}` : formatTime(duration);
  return (
    <button
      type="button"
      className="time"
      title={remaining ? t('Показати тривалість') : t('Показати час, що залишився')}
      onClick={() => {
        setRemaining(!remaining);
      }}
    >
      {`${formatTime(elapsed)} / ${end}`}
    </button>
  );
}

function PlayPause(): ReactElement {
  // A start that a call holds is not loading: it waits, and the button plays it.
  const held = usePlayer((snapshot) => snapshot.view?.held === true);
  const loading = usePlayer(
    (snapshot) =>
      (snapshot.pending !== null && snapshot.view?.held !== true) ||
      snapshot.view?.buffering === true,
  );
  const paused = usePlayer((snapshot) => snapshot.view?.paused !== false) || held;
  const label = loading ? t('Завантаження') : paused ? t('Відтворити') : t('Пауза');
  return (
    <BarButton label={label} command={{ kind: 'toggle' }}>
      {loading ? (
        <LoaderCircle className="spin" aria-hidden />
      ) : paused ? (
        <Play className="solid" aria-hidden />
      ) : (
        <Pause className="solid" aria-hidden />
      )}
    </BarButton>
  );
}

/** The artists and the album of the track that plays, as links where the queue names their pages. */
function Byline({
  artist,
  row,
}: {
  readonly artist: string;
  readonly row: QueueEntry | null;
}): ReactElement {
  const artists = row?.artists ?? [];
  const album = row?.album ?? null;
  return (
    <span className="track-byline">
      {artists.length > 0 ? <CreditList credits={artists} /> : artist}
      {album !== null && (
        <>
          {(artists.length > 0 || artist !== '') && ' • '}
          <CreditLink credit={album} />
        </>
      )}
    </span>
  );
}

function NowPlaying({
  onPage,
  children,
}: {
  readonly onPage: () => void;
  readonly children: ReactElement;
}): ReactElement {
  const pending = usePlayer((snapshot) => snapshot.pending);
  const song = usePlayer((snapshot) => snapshot.view?.song ?? null);
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const title = pending?.title ?? (ad ? t('Реклама') : (song?.title ?? ''));
  const artwork = pending !== null ? pending.artwork : (song?.artwork ?? null);
  const row = usePlayer(
    (snapshot) =>
      snapshot.queue.entries.find(
        (entry) => entry.selected && entry.videoId === snapshot.view?.song?.videoId,
      ) ?? null,
  );
  const openMenu = useContextMenu();
  const store = usePlayerStore();
  const held = usePlayer((snapshot) => snapshot.view?.held === true);
  const starting = usePlayer((snapshot) => snapshot.view?.starting ?? null);
  const narrow = useSyncExternalStore(watchNarrow, () => window.matchMedia(narrowQuery).matches);
  const repeat = usePlayer((snapshot) => snapshot.view?.repeat ?? 'off');
  const shuffle = usePlayer((snapshot) => snapshot.view?.shuffle === true);
  const dontResume = (): void => {
    store.command({ kind: 'pause' });
  };
  let subject: MenuSubject | null = null;
  if (held && pending !== null && starting !== null) {
    const item = itemOfChosen(starting, pending);
    subject = { item, place: 'heldStart', dontResume };
  } else if (pending === null && !ad && song !== null) {
    subject = {
      item: itemOfSong(song, row),
      place: 'playerBar',
      ...(held && { dontResume }),
      ...(narrow && { modes: { repeat, shuffle } }),
    };
  }
  return (
    <div
      className="now"
      onContextMenu={(event) => {
        if (subject !== null) openMenu(subject, event);
      }}
    >
      <button
        type="button"
        className="now-cover"
        aria-label={t('Відкрити сторінку програвача')}
        title={t('Відкрити сторінку програвача')}
        onClick={onPage}
      >
        <Artwork src={artwork} round={false} />
      </button>
      <div className="now-text">
        <button type="button" className="title now-title" title={title} onClick={onPage}>
          {title}
        </button>
        {pending !== null ? (
          <span className="track-byline">{pending.subtitle}</span>
        ) : (
          !ad && song !== null && <Byline artist={song.artist} row={row} />
        )}
      </div>
      {children}
      {subject !== null && <MoreButton subject={subject} />}
    </div>
  );
}

/** The buttons that open the player page, on a tab or as it was left. */
function PageButtons({
  open,
  tab,
  stores,
  onToggle,
}: {
  readonly open: boolean;
  readonly tab: PlayerTab;
  readonly stores: TrackStores;
  readonly onToggle: (tab: PlayerTab | null) => void;
}): ReactElement {
  const noLyrics = hasNoLyrics(useCurrentDetails(stores).state);
  const page = open ? t('Закрити сторінку програвача') : t('Відкрити сторінку програвача');
  return (
    <>
      <button
        type="button"
        className="icon"
        aria-label={t('Черга')}
        title={t('Черга')}
        aria-pressed={open && tab === 'upNext'}
        onClick={() => {
          onToggle('upNext');
        }}
      >
        <ListMusic aria-hidden />
      </button>
      <button
        type="button"
        className="icon"
        aria-label={t('Текст')}
        title={t('Текст')}
        aria-pressed={open && tab === 'lyrics'}
        disabled={noLyrics}
        onClick={() => {
          onToggle('lyrics');
        }}
      >
        <MicVocal aria-hidden />
      </button>
      <button
        type="button"
        className="icon"
        aria-label={page}
        title={page}
        onClick={() => {
          onToggle(null);
        }}
      >
        {open ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
      </button>
    </>
  );
}

interface Props {
  readonly pageOpen: boolean;
  readonly pageTab: PlayerTab;
  readonly stores: TrackStores;
  readonly onTogglePage: (tab: PlayerTab | null) => void;
  readonly signedIn: boolean;
  readonly showDislike: boolean;
  readonly onSignIn: () => void;
}

/** Whether a press landed on the bar itself, not on something in it. */
function onBare(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest('button, input, [role="slider"], [popover]') === null
  );
}

/** The bar at the bottom, there only while something plays or is about to. */
export function PlayerBar(props: Props): ReactElement | null {
  const { pageOpen, pageTab, stores, onTogglePage } = props;
  const shown = usePlayer(
    (snapshot) => snapshot.pending !== null || (snapshot.view?.song ?? null) !== null,
  );
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const repeat = usePlayer((snapshot) => snapshot.view?.repeat ?? 'off');
  const shuffle = usePlayer((snapshot) => snapshot.view?.shuffle === true);
  const store = usePlayerStore();
  // A press that began on a control and was let go beside it is not a press on the bar.
  const bare = useRef(false);
  // Tracks dropped on the bar play next.
  const drop = useDropTarget(
    (kinds) => !ad && kinds.includes(DRAG.any),
    (drag) => {
      store.enqueueDrag(drag, true);
    },
  );
  if (!shown) return null;
  return (
    <footer
      className="player-bar"
      aria-label={t('Програвач')}
      data-over={drop.over || undefined}
      {...drop.handlers}
      onPointerDown={(event) => {
        bare.current = onBare(event.target);
      }}
      onClick={(event) => {
        if (bare.current && onBare(event.target)) onTogglePage(null);
      }}
    >
      <ProgressLine />
      <div className="transport">
        <BarButton label={t('Попередній')} command={{ kind: 'previous' }}>
          <SkipBack className="solid" aria-hidden />
        </BarButton>
        <PlayPause />
        <BarButton label={t('Наступний')} command={{ kind: 'next' }} disabled={ad}>
          <SkipForward className="solid" aria-hidden />
        </BarButton>
        <Time />
        <span className="modes">
          <BarButton
            label={repeatTitles[repeat]}
            command={{ kind: 'cycleRepeat' }}
            pressed={repeat !== 'off'}
          >
            {repeat === 'one' ? <Repeat1 aria-hidden /> : <Repeat aria-hidden />}
          </BarButton>
          <BarButton label={t('Перемішати')} command={{ kind: 'toggleShuffle' }} pressed={shuffle}>
            <Shuffle aria-hidden />
          </BarButton>
        </span>
      </div>
      <NowPlaying
        onPage={() => {
          onTogglePage(null);
        }}
      >
        <RatingButtons
          stores={stores}
          signedIn={props.signedIn}
          showDislike={props.showDislike}
          onSignIn={props.onSignIn}
        />
      </NowPlaying>
      <div className="options">
        <VolumeControl />
        <PageButtons open={pageOpen} tab={pageTab} stores={stores} onToggle={onTogglePage} />
      </div>
    </footer>
  );
}
