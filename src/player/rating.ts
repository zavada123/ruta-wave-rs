import { useSyncExternalStore } from 'react';

import type { Rating } from '../bindings';
import { usePlayer, usePlayerStore } from './context';
import type { PlayerStore } from './store';
import { useCurrentDetails, type TrackStores } from './tracks';
import { t } from '../i18n';

export function signInToRate(rating: Rating): string {
  return rating === 'dislike'
    ? t('Увійдіть, щоб позначати пісні як небажані')
    : t('Увійдіть, щоб вподобати пісні');
}

/** Pressing what is already chosen takes it back. */
export function toggled(current: Rating, pressed: Rating): Rating {
  return current === pressed ? 'indifferent' : pressed;
}

/** The key's version of the buttons: rates the track that plays, unless it is an advert. */
export function rateCurrent(store: PlayerStore, tracks: TrackStores, pressed: Rating): void {
  const { view, pending } = store.snapshot();
  const song = view?.song ?? null;
  if (song === null || pending !== null || view?.ad === true) return;
  const details = tracks.details.get({
    videoId: song.videoId,
    playlistId: song.playlistId ?? null,
  });
  const told = details?.status === 'loaded' ? (details.data.rating ?? null) : null;
  const current = store.ratings.get(song.videoId) ?? told ?? 'indifferent';
  store.ratings.rate(song.videoId, toggled(current, pressed));
}

export interface CurrentRating {
  /** `null` while there is no track to rate. */
  readonly videoId: string | null;
  readonly rating: Rating;
}

/** What the account thinks of the track that plays. */
export function useCurrentRating(tracks: TrackStores): CurrentRating {
  const { ratings } = usePlayerStore();
  const playing = usePlayer((snapshot) => snapshot.view?.song?.videoId ?? null);
  const busy = usePlayer((snapshot) => snapshot.pending !== null || snapshot.view?.ad === true);
  const { state } = useCurrentDetails(tracks);
  const videoId = busy ? null : playing;
  const chosen = useSyncExternalStore(ratings.subscribe, () =>
    videoId === null ? undefined : ratings.get(videoId),
  );
  const told = state?.status === 'loaded' ? (state.data.rating ?? null) : null;
  return { videoId, rating: chosen ?? (videoId === null ? null : told) ?? 'indifferent' };
}
