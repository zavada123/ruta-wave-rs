import type { TimedLine } from '../bindings';

/** The line being sung at `ms`: the last one that has started, or -1 before the first. */
export function lineAt(lines: readonly TimedLine[], ms: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((lines[middle]?.startMs ?? 0) <= ms) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
