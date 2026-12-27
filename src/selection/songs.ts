import type { Item, VideoId } from '../bindings';

/** The songs of a pick that can be played. */
export function songsOf(items: readonly Item[]): VideoId[] {
  return items.flatMap(({ target, available }) =>
    available && target.kind === 'song' ? [target.videoId] : [],
  );
}
