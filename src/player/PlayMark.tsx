import { LoaderCircle, Play } from 'lucide-react';
import type { ReactElement } from 'react';

import type { Item, PlayRequest } from '../bindings';
import { usePlayer, usePlayerStore } from './context';
import { playRequestOf, requestKey } from './items';
import type { PlayerSnapshot } from './store';
import { t } from '../i18n';

/** How an item stands with the player. */
export type Indicator = 'idle' | 'loading' | 'playing' | 'paused';

function indicatorOf(snapshot: PlayerSnapshot, request: PlayRequest | null): Indicator {
  if (request === null) return 'idle';
  if (snapshot.pending?.key === requestKey(request)) {
    return snapshot.view?.held === true ? 'paused' : 'loading';
  }
  const song = snapshot.view?.song ?? null;
  if (song === null) return 'idle';
  const current =
    request.kind === 'list'
      ? song.playlistId === request.playlistId
      : song.videoId === request.videoId;
  if (!current) return 'idle';
  return snapshot.view?.paused === true ? 'paused' : 'playing';
}

export function useIndicator(item: Item): Indicator {
  const request = playRequestOf(item);
  return usePlayer((snapshot) => indicatorOf(snapshot, request));
}

/** What a cover shows: a play sign on hover, bars for the current track, a spinner on the way. */
export function PlayMark({ state }: { readonly state: Indicator }): ReactElement {
  return (
    <span className="play-mark" data-state={state} aria-hidden>
      {state === 'idle' && <Play />}
      {state === 'loading' && <LoaderCircle className="spin" />}
      {(state === 'playing' || state === 'paused') && (
        <span className="bars">
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}

/**
 * The button that plays an item: over the whole of a track, in the corner of a cover, or over the
 * picture of a row whose own click does something else.
 */
export function PlayButton({
  item,
  place,
  state,
}: {
  readonly item: Item;
  readonly place: 'cover' | 'corner' | 'art';
  readonly state: Indicator;
}): ReactElement {
  const store = usePlayerStore();
  return (
    <button
      type="button"
      className={`play-${place}`}
      aria-label={t('Відтворити: {title}', { title: item.title })}
      aria-busy={state === 'loading'}
      onClick={() => {
        store.play(item);
      }}
    >
      {place !== 'cover' && state === 'idle' && <Play aria-hidden />}
    </button>
  );
}
