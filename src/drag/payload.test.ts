import { describe, expect, it } from 'vitest';

import { MOST_DRAGGED, parseDrag, songsDrag } from './payload';

describe('a drag', () => {
  it('reads back what it carries', () => {
    const drag = songsDrag(['abc', 'def']);
    expect(parseDrag(JSON.stringify(drag))).toEqual(drag);
  });

  it('takes nothing that is not an id, and no endless list', () => {
    expect(parseDrag('not json')).toBeNull();
    expect(parseDrag('[]')).toBeNull();
    expect(parseDrag(JSON.stringify({ videoIds: ['a b'] }))).toBeNull();
    const long = Array.from({ length: MOST_DRAGGED + 1 }, () => 'a');
    expect(parseDrag(JSON.stringify({ videoIds: long }))).toBeNull();
    const odd = parseDrag(
      JSON.stringify({
        videoIds: [],
        list: { kind: 'playlist', playlistId: '../x' },
        queued: { index: -1, videoId: 'a' },
      }),
    );
    expect(odd).toEqual({ videoIds: [], list: null, rows: null, queued: null });
  });

  it('carries at most as much as one request takes', () => {
    const many = Array.from({ length: MOST_DRAGGED + 5 }, () => 'a');
    expect(songsDrag(many)?.videoIds).toHaveLength(MOST_DRAGGED);
    expect(songsDrag([])).toBeNull();
  });
});
