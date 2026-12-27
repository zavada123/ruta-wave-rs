import { describe, expect, it } from 'vitest';

import type { Item } from '../bindings';
import { inFrontOf, moved, reorderOf, without } from './rows';

function row(setVideoId: string): Item {
  return {
    target: { kind: 'song', videoId: `video-${setVideoId}`, playlistId: null, video: false },
    title: setVideoId,
    artists: [],
    explicit: false,
    available: true,
    setVideoId,
  };
}

const places = (rows: readonly Item[]): unknown[] => rows.map((each) => each.setVideoId);

describe('rows of an own playlist', () => {
  const rows = [row('a'), row('b'), row('c')];

  it('leave by their place', () => {
    expect(places(without(rows, 'b'))).toEqual(['a', 'c']);
  });

  it('come back in front of the one that followed', () => {
    expect(places(inFrontOf(without(rows, 'b'), row('new'), 'c'))).toEqual(['a', 'new', 'c']);
  });

  it('come back at the end when none followed, or it is gone too', () => {
    expect(places(inFrontOf(without(rows, 'c'), row('c'), null))).toEqual(['a', 'b', 'c']);
    expect(places(inFrontOf(without(rows, 'b'), row('b'), 'gone'))).toEqual(['a', 'c', 'b']);
  });

  it('are not doubled', () => {
    expect(places(inFrontOf(rows, row('b'), 'a'))).toEqual(['b', 'a', 'c']);
  });
});

describe('a change of order', () => {
  const rows = ['a', 'b', 'c', 'd', 'e'].map(row);

  function after(moving: string[], before: string | null): unknown[] | null {
    const reorder = reorderOf(rows, moving, before, true);
    if (reorder === null) return null;
    const changed = moved(rows, reorder.moves);
    expect(places(moved(changed, reorder.back ?? []))).toEqual(places(rows));
    return places(changed);
  }

  it('takes rows as one block in front of another, and can be taken back', () => {
    expect(after(['d'], 'b')).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(after(['a', 'c'], 'e')).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(after(['b', 'e'], null)).toEqual(['a', 'c', 'd', 'b', 'e']);
    // Dropped on a row of the block itself: it goes in front of the next one that stays.
    expect(after(['b', 'd'], 'b')).toEqual(['a', 'b', 'd', 'c', 'e']);
  });

  it('is nothing when nothing would move', () => {
    expect(after(['b'], 'b')).toBeNull();
    expect(after(['b'], 'c')).toBeNull();
    expect(after(['e'], null)).toBeNull();
    expect(after(['x'], 'a')).toBeNull();
  });

  it('does not guess at rows that are not loaded', () => {
    expect(reorderOf(rows, ['a'], null, false)).toBeNull();
    // Moving the last loaded row leaves no way to say where it was.
    expect(reorderOf(rows, ['e'], 'a', false)?.back).toBeNull();
    expect(reorderOf(rows, ['a'], 'c', false)?.back).toEqual([{ setVideoId: 'a', successor: 'b' }]);
  });
});
