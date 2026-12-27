import {
  commands,
  type BrowseTarget,
  type Lyrics,
  type Related,
  type TrackDetails,
} from '../bindings';
import { PageStore, type Fetched, type PageState } from '../catalog/pageStore';
import { useOptionalPage } from '../catalog/usePage';
import { usePlayer } from './context';

/** A track in the queue it plays in. */
export interface TrackRequest {
  readonly videoId: string;
  readonly playlistId: string | null;
}

/** A store of answers that come whole. */
function whole<R, D>(first: (request: R) => Promise<Fetched<D>>): PageStore<R, D> {
  return new PageStore({
    first,
    more: () => Promise.resolve({ kind: 'failed', reason: 'unexpected' }),
  });
}

/** What the player page has fetched about the tracks that played. */
export interface TrackStores {
  readonly details: PageStore<TrackRequest, TrackDetails>;
  readonly lyrics: PageStore<BrowseTarget, Lyrics>;
  readonly related: PageStore<BrowseTarget, Related>;
}

export function trackStores(): TrackStores {
  return {
    details: whole<TrackRequest, TrackDetails>(async ({ videoId, playlistId }) => {
      const reply = await commands.trackDetails(videoId, playlistId);
      return reply.kind === 'failed' ? reply : { kind: 'loaded', data: reply.details, next: null };
    }),
    lyrics: whole<BrowseTarget, Lyrics>(async (target) => {
      const reply = await commands.lyrics(target);
      return reply.kind === 'failed' ? reply : { kind: 'loaded', data: reply.lyrics, next: null };
    }),
    related: whole<BrowseTarget, Related>(async (target) => {
      const reply = await commands.related(target);
      return reply.kind === 'failed' ? reply : { kind: 'loaded', data: reply.related, next: null };
    }),
  };
}

export interface CurrentDetails {
  /** `null` while nothing plays. */
  readonly request: TrackRequest | null;
  readonly state: PageState<TrackDetails> | null;
}

/** What surrounds the track that plays, fetched as soon as it does. */
export function useCurrentDetails(stores: TrackStores): CurrentDetails {
  const videoId = usePlayer((snapshot) => snapshot.view?.song?.videoId ?? null);
  const playlistId = usePlayer((snapshot) => snapshot.view?.song?.playlistId ?? null);
  const request = videoId === null ? null : { videoId, playlistId };
  return { request, state: useOptionalPage(stores.details, request) };
}

/** Whether the track is known to have no words. */
export function hasNoLyrics(state: PageState<TrackDetails> | null): boolean {
  return state?.status === 'loaded' && (state.data.lyrics ?? null) === null;
}
