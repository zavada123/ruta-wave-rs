import {
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useState, type ReactElement } from 'react';

import type { Command, Repeat as RepeatMode } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { usePlayer, usePlayerStore } from './context';
import { formatTime } from './items';
import { ProgressLine } from './ProgressLine';
import { VolumeControl } from './VolumeControl';

const repeatTitles: Readonly<Record<RepeatMode, string>> = {
  off: 'Повтор: вимкнено',
  all: 'Повтор: усі',
  one: 'Повтор: один',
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
      title={remaining ? 'Показати тривалість' : 'Показати, скільки залишилось'}
      onClick={() => {
        setRemaining(!remaining);
      }}
    >
      {`${formatTime(elapsed)} / ${end}`}
    </button>
  );
}

function PlayPause(): ReactElement {
  const loading = usePlayer(
    (snapshot) => snapshot.pending !== null || snapshot.view?.buffering === true,
  );
  const paused = usePlayer((snapshot) => snapshot.view?.paused !== false);
  const label = loading ? 'Завантаження' : paused ? 'Відтворити' : 'Пауза';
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

function NowPlaying(): ReactElement {
  const pending = usePlayer((snapshot) => snapshot.pending);
  const song = usePlayer((snapshot) => snapshot.view?.song ?? null);
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const title = pending?.title ?? (ad ? 'Реклама' : (song?.title ?? ''));
  const byline = pending !== null ? pending.subtitle : ad ? null : (song?.artist ?? null);
  const artwork = pending !== null ? pending.artwork : (song?.artwork ?? null);
  return (
    <div className="now">
      <Artwork src={artwork} round={false} />
      <div className="now-text">
        <span className="title" title={title}>
          {title}
        </span>
        {byline !== null && <span className="track-byline">{byline}</span>}
      </div>
    </div>
  );
}

/** The bar at the bottom, there only while something plays or is about to. */
export function PlayerBar(): ReactElement | null {
  const shown = usePlayer(
    (snapshot) => snapshot.pending !== null || (snapshot.view?.song ?? null) !== null,
  );
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const repeat = usePlayer((snapshot) => snapshot.view?.repeat ?? 'off');
  const shuffle = usePlayer((snapshot) => snapshot.view?.shuffle === true);
  if (!shown) return null;
  return (
    <footer className="player-bar" aria-label="Плеєр">
      <ProgressLine />
      <div className="transport">
        <BarButton label="Попередній" command={{ kind: 'previous' }}>
          <SkipBack className="solid" aria-hidden />
        </BarButton>
        <PlayPause />
        <BarButton label="Наступний" command={{ kind: 'next' }} disabled={ad}>
          <SkipForward className="solid" aria-hidden />
        </BarButton>
        <Time />
        <BarButton
          label={repeatTitles[repeat]}
          command={{ kind: 'cycleRepeat' }}
          pressed={repeat !== 'off'}
        >
          {repeat === 'one' ? <Repeat1 aria-hidden /> : <Repeat aria-hidden />}
        </BarButton>
        <BarButton label="Перемішати" command={{ kind: 'toggleShuffle' }} pressed={shuffle}>
          <Shuffle aria-hidden />
        </BarButton>
      </div>
      <NowPlaying />
      <div className="options">
        <VolumeControl />
      </div>
    </footer>
  );
}
