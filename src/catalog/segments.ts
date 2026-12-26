import type { Credit } from '../bindings';

export interface Segment {
  readonly text: string;
  /** Set when the words name an artist or an album with a page. */
  readonly credit: Credit | null;
}

/** A line of the site cut where it names someone it links to, in the order named. */
export function linked(line: string, credits: readonly Credit[]): Segment[] {
  const segments: Segment[] = [];
  let rest = line;
  for (const credit of credits) {
    const at = rest.indexOf(credit.name);
    if (at < 0 || credit.name === '') continue;
    if (at > 0) segments.push({ text: rest.slice(0, at), credit: null });
    segments.push({ text: credit.name, credit });
    rest = rest.slice(at + credit.name.length);
  }
  if (rest !== '') segments.push({ text: rest, credit: null });
  return segments;
}
