import { expect, test } from 'vitest';

import { sungOf, wordsOf } from './karaoke';

test('a line gives its time to its words by their length', () => {
  expect(wordsOf({ text: ' Ой  у лузі ', startMs: 1000, endMs: 2400 })).toEqual([
    { text: 'Ой', startMs: 1000, endMs: 1400 },
    { text: 'у', startMs: 1400, endMs: 1600 },
    { text: 'лузі', startMs: 1600, endMs: 2400 },
  ]);
});

test('a line with no end, or no words, stays whole', () => {
  expect(wordsOf({ text: 'Ой у лузі', startMs: 1000, endMs: null })).toEqual([]);
  expect(wordsOf({ text: 'Ой у лузі', startMs: 1000, endMs: 1000 })).toEqual([]);
  expect(wordsOf({ text: '  ', startMs: 1000, endMs: 2000 })).toEqual([]);
});

test('a word fills as it is sung', () => {
  const word = { startMs: 100, endMs: 300 };
  expect([0, 100, 150, 300, 900].map((ms) => sungOf(word, ms))).toEqual([0, 0, 0.25, 1, 1]);
});
