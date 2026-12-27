import { expect, test } from 'vitest';

import { lineAt } from './lines';

const lines = [
  { text: 'a', startMs: 100 },
  { text: 'b', startMs: 500 },
  { text: 'c', startMs: 900 },
];

test('the line being sung is the last one that has started', () => {
  expect([0, 100, 499, 500, 900, 10_000].map((ms) => lineAt(lines, ms))).toEqual([
    -1, 0, 0, 1, 2, 2,
  ]);
  expect(lineAt([], 100)).toBe(-1);
});
