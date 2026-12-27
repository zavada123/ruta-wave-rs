import { useEffect, useRef, type ReactElement } from 'react';

import type { BrowseTarget, TimedLyrics } from '../bindings';
import { Empty, LoadError } from '../catalog/states';
import { usePage } from '../catalog/usePage';
import { usePlayer, usePlayerStore } from './context';
import { lineAt } from './lines';
import { PanelSkeleton } from './Panel';
import type { TrackStores } from './tracks';
import { t } from '../i18n';

/** Lines that follow the track; choosing one moves to it. */
function Timed({ lyrics }: { readonly lyrics: TimedLyrics }): ReactElement {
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

  return (
    <div className="lyrics" ref={list}>
      {lyrics.lines.map((line, index) => (
        <button
          key={`${String(index)}-${String(line.startMs)}`}
          type="button"
          className="lyric-line"
          aria-current={index === current ? 'true' : undefined}
          disabled={ad}
          onClick={() => {
            store.command({ kind: 'seekTo', ms: line.startMs });
          }}
        >
          {line.text}
        </button>
      ))}
      {(lyrics.source ?? null) !== null && <p className="lyrics-source">{lyrics.source}</p>}
    </div>
  );
}

export function LyricsTab({
  target,
  stores,
}: {
  readonly target: BrowseTarget;
  readonly stores: TrackStores;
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
  if (timed !== null) return <Timed key={target.browseId} lyrics={timed} />;
  const plain = state.data.plain ?? null;
  if (plain === null) return <Empty title={t('Тексту пісні немає')} message={null} />;
  return (
    <div className="lyrics" key={target.browseId}>
      <p className="lyrics-words">{plain.text}</p>
      {(plain.source ?? null) !== null && <p className="lyrics-source">{plain.source}</p>}
    </div>
  );
}
