import { Fragment, useEffect, useRef, type ReactElement, type RefObject } from 'react';

import type { BrowseTarget, TimedLyrics } from '../bindings';
import { Empty, LoadError } from '../catalog/states';
import { usePage } from '../catalog/usePage';
import { usePlayer, usePlayerStore } from './context';
import { sungOf, wordsOf } from './karaoke';
import { lineAt } from './lines';
import { PanelSkeleton } from './Panel';
import type { TrackStores } from './tracks';
import { t } from '../i18n';

/** The player reports the time a few times a second; between, the words run on for this long. */
const MAX_AHEAD = 1000;

/** Fills the words of the current line as they are sung. */
function useSinging(list: RefObject<HTMLDivElement | null>, current: number, on: boolean): void {
  const store = usePlayerStore();
  useEffect(() => {
    if (!on) return;
    const words = [
      ...(list.current?.querySelectorAll<HTMLElement>('[aria-current="true"] .lyric-word') ?? []),
    ];
    if (words.length === 0) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let elapsed = store.snapshot().view?.elapsedMs ?? 0;
    let heard = performance.now();
    let ran = false;
    let frame = 0;
    function paint(): void {
      frame = 0;
      const view = store.snapshot().view;
      const now = performance.now();
      const running = view !== null && !view.paused && !view.ad && !view.buffering;
      if (!running || !ran || view.elapsedMs !== elapsed) {
        elapsed = view?.elapsedMs ?? elapsed;
        heard = now;
      }
      ran = running;
      const ms = elapsed + Math.min(now - heard, MAX_AHEAD);
      for (const word of words) {
        const times = {
          startMs: Number(word.dataset['startMs']),
          endMs: Number(word.dataset['endMs']),
        };
        const sung = sungOf(times, ms);
        const shown = Math.round((still ? Math.ceil(sung) : sung) * 100);
        word.style.setProperty('--sung', `${String(shown)}%`);
      }
      if (running) frame = window.requestAnimationFrame(paint);
    }
    const unsubscribe = store.subscribe(() => {
      if (frame === 0) paint();
    });
    paint();
    return () => {
      unsubscribe();
      window.cancelAnimationFrame(frame);
      for (const word of words) word.style.removeProperty('--sung');
    };
  }, [current, on, list, store]);
}

/** Lines that follow the track; choosing a line, or a word of it, moves there. */
function Timed({
  lyrics,
  karaoke,
}: {
  readonly lyrics: TimedLyrics;
  readonly karaoke: boolean;
}): ReactElement {
  const store = usePlayerStore();
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const current = usePlayer((snapshot) => lineAt(lyrics.lines, snapshot.view?.elapsedMs ?? 0));
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = list.current;
    const line = element?.querySelector<HTMLElement>('[aria-current="true"]') ?? null;
    if (element === null || line === null) return;
    element.scrollTo({
      top: line.offsetTop - (element.clientHeight - line.offsetHeight) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [current]);

  useSinging(list, current, karaoke);

  return (
    <div className="lyrics" ref={list}>
      {karaoke && (
        <p className="lyrics-estimated" title={t('Час слів оцінено за часом рядків')}>
          {t('Орієнтовний таймінг')}
        </p>
      )}
      {lyrics.lines.map((line, index) => {
        const words = karaoke ? wordsOf(line) : [];
        return (
          <button
            key={`${String(index)}-${String(line.startMs)}`}
            type="button"
            className="lyric-line"
            aria-current={index === current ? 'true' : undefined}
            disabled={ad}
            onClick={(event) => {
              const word =
                event.target instanceof HTMLElement ? event.target.dataset['startMs'] : undefined;
              const ms = word === undefined ? line.startMs : Number(word);
              store.command({ kind: 'seekTo', ms });
            }}
          >
            {words.length === 0
              ? line.text
              : words.map((word, at) => (
                  <Fragment key={`${String(at)}-${word.text}`}>
                    {at > 0 && ' '}
                    <span
                      className="lyric-word"
                      data-start-ms={word.startMs}
                      data-end-ms={word.endMs}
                    >
                      {word.text}
                    </span>
                  </Fragment>
                ))}
          </button>
        );
      })}
      {(lyrics.source ?? null) !== null && <p className="lyrics-source">{lyrics.source}</p>}
    </div>
  );
}

export function LyricsTab({
  target,
  stores,
  karaoke,
}: {
  readonly target: BrowseTarget;
  readonly stores: TrackStores;
  readonly karaoke: boolean;
}): ReactElement {
  const state = usePage(stores.lyrics, target);
  if (state.status === 'loading') return <PanelSkeleton />;
  if (state.status === 'failed') {
    return (
      <LoadError
        title={t('Не вдалося завантажити текст')}
        reason={state.reason}
        onRetry={() => {
          stores.lyrics.reload(target);
        }}
      />
    );
  }
  const timed = state.data.timed ?? null;
  if (timed !== null) return <Timed key={target.browseId} lyrics={timed} karaoke={karaoke} />;
  const plain = state.data.plain ?? null;
  if (plain === null) return <Empty title={t('Тексту пісні немає')} message={null} />;
  return (
    <div className="lyrics" key={target.browseId}>
      <p className="lyrics-words">{plain.text}</p>
      {(plain.source ?? null) !== null && <p className="lyrics-source">{plain.source}</p>}
    </div>
  );
}
