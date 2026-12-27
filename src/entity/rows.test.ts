import { describe, expect, it } from 'vitest';

import type { Item } from '../bindings';
import { inFrontOf, without } from './rows';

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
