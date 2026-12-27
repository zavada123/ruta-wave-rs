import { LoaderCircle, Pause, Play, SkipBack, SkipForward, ThumbsUp, X } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import { commands, type Command } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { PlayerContext, usePlayer, usePlayerStore } from '../player/context';
import { toggled, useCurrentRating } from '../player/rating';
import type { PlayerStore } from '../player/store';
import { trackStores, type TrackStores } from '../player/tracks';
import { useNativeFeel } from '../shell/useNativeFeel';
import { t } from '../i18n';

function showMain(): void {
  commands.showMainWindow().catch(() => undefined);
}

/** The keys of the mini player: the same as the bar's, for what it has. */
function commandFor(event: KeyboardEvent): Command | null {
  // A focused button takes the space bar as its own press.
  if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    return event.repeat ? null : { kind: 'toggle' };
  }
  if (!event.ctrlKey || event.altKey || event.shiftKey) return null;
  if (event.code === 'ArrowLeft') return { kind: 'previous' };
  if (event.code === 'ArrowRight') return { kind: 'next' };
  return null;
}

function Progress(): ReactElement {
  const elapsed = usePlayer((snapshot) => snapshot.view?.elapsedMs ?? 0);
  const duration = usePlayer((snapshot) => snapshot.view?.song?.durationMs ?? 0);
  const fraction = duration > 0 ? Math.min(elapsed / duration, 1) : 0;
  return (
    <div
      className="mini-progress"
      role="progressbar"
      aria-label={t('Позиція відтворення')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
    >
      <div style={{ width: `${String(fraction * 100)}%` }} />
    </div>
  );
}

function Like({
  tracks,
  signedIn,
}: {
  readonly tracks: TrackStores;
  readonly signedIn: boolean;
}): ReactElement {
  const { ratings } = usePlayerStore();
  const { videoId, rating } = useCurrentRating(tracks);
  const liked = signedIn && rating === 'like';
  return (
    <button
      type="button"
      className="icon"
      aria-label={t('Подобається')}
      title={t('Подобається')}
      aria-pressed={liked}
      disabled={!signedIn || videoId === null}
      onClick={() => {
        if (videoId !== null) ratings.rate(videoId, toggled(rating, 'like'));
      }}
    >
      <ThumbsUp className={liked ? 'solid' : undefined} aria-hidden />
    </button>
  );
}

function Mini({ tracks }: { readonly tracks: TrackStores }): ReactElement {
  const store = usePlayerStore();
  const [signedIn, setSignedIn] = useState(false);
  const song = usePlayer((snapshot) => snapshot.view?.song ?? null);
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const paused = usePlayer((snapshot) => snapshot.view?.paused !== false);
  const loading = usePlayer(
    (snapshot) =>
      ((snapshot.view?.starting ?? null) !== null && snapshot.view?.held !== true) ||
      snapshot.view?.buffering === true,
  );
  useNativeFeel();
  useEffect(() => {
    store.connect();
    commands.sessionStatus().then(
      (session) => {
        setSignedIn(session.kind === 'signedIn');
      },
      () => undefined,
    );
    function onKey(event: KeyboardEvent): void {
      const command = commandFor(event);
      if (command !== null) store.command(command);
      else if (event.ctrlKey && event.code === 'Digit0') showMain();
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [store]);

  const label = loading ? t('Завантаження') : paused ? t('Відтворити') : t('Пауза');
  const none = song === null;
  return (
    <main className="mini" data-tauri-drag-region>
      <button
        type="button"
        className="mini-art"
        aria-label={t('Показати RutaWave')}
        title={t('Показати RutaWave')}
        onClick={showMain}
      >
        <Artwork src={song?.artwork ?? null} round={false} />
      </button>
      <div className="mini-main" data-tauri-drag-region>
        <div className="mini-titles" data-tauri-drag-region>
          {ad ? (
            <p data-tauri-drag-region>{t('Реклама')}</p>
          ) : song === null ? (
            <p data-tauri-drag-region>{t('Нічого не грає')}</p>
          ) : (
            <>
              <p data-tauri-drag-region>{song.title}</p>
              <p data-tauri-drag-region>{song.artist}</p>
            </>
          )}
        </div>
        <div className="mini-transport">
          <button
            type="button"
            className="icon"
            aria-label={t('Попередній')}
            title={t('Попередній (Ctrl+←)')}
            disabled={none}
            onClick={() => {
              store.command({ kind: 'previous' });
            }}
          >
            <SkipBack className="solid" aria-hidden />
          </button>
          <button
            type="button"
            className="icon"
            aria-label={label}
            title={label}
            disabled={none && !loading}
            onClick={() => {
              store.command({ kind: 'toggle' });
            }}
          >
            {loading ? (
              <LoaderCircle className="spin" aria-hidden />
            ) : paused ? (
              <Play className="solid" aria-hidden />
            ) : (
              <Pause className="solid" aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="icon"
            aria-label={t('Наступний')}
            title={t('Наступний (Ctrl+→)')}
            disabled={none || ad}
            onClick={() => {
              store.command({ kind: 'next' });
            }}
          >
            <SkipForward className="solid" aria-hidden />
          </button>
          <Like tracks={tracks} signedIn={signedIn && !ad} />
        </div>
      </div>
      <button
        type="button"
        className="mini-close"
        aria-label={t('Закрити міні-плеєр')}
        title={t('Закрити')}
        onClick={() => {
          commands.closeMiniPlayer().catch(() => undefined);
        }}
      >
        <X aria-hidden />
      </button>
      <Progress />
    </main>
  );
}

/** What the mini player's window shows. */
export function MiniPlayer({ player }: { readonly player: PlayerStore }): ReactElement {
  const [tracks] = useState(trackStores);
  return (
    <PlayerContext value={player}>
      <Mini tracks={tracks} />
    </PlayerContext>
  );
}
