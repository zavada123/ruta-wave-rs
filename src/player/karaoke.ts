import type { TimedLine } from '../bindings';

export interface Word {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

/**
 * The words of a line with their times, which the site does not give: the line's time is spread
 * over them by their number of characters. A line with no known end stays whole.
 */
export function wordsOf(line: TimedLine): readonly Word[] {
  const end = line.endMs ?? null;
  if (end === null || end <= line.startMs) return [];
  const tokens = line.text
    .split(/\s+/u)
    .filter((text) => text !== '')
    .map((text) => ({ text, length: Array.from(text).length }));
  const total = tokens.reduce((sum, token) => sum + token.length, 0);
  const at = (count: number): number =>
    line.startMs + Math.round(((end - line.startMs) * count) / total);
  let before = 0;
  return tokens.map(({ text, length }) => {
    const startMs = at(before);
    before += length;
    return { text, startMs, endMs: at(before) };
  });
}

/** How much of a word has been sung at `ms`, from 0 to 1. */
export function sungOf(word: Pick<Word, 'startMs' | 'endMs'>, ms: number): number {
  if (ms >= word.endMs) return 1;
  if (ms <= word.startMs) return 0;
  return (ms - word.startMs) / (word.endMs - word.startMs);
}
