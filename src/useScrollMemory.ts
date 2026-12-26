import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * Each page is found again where it was left; a new one starts at its top.
 *
 * Returns what goes on the scrolling element, its scroll handler and a way back to the top.
 */
export function useScrollMemory(
  page: string,
): readonly [RefObject<HTMLElement | null>, () => void, () => void] {
  const ref = useRef<HTMLElement>(null);
  const [positions] = useState(() => new Map<string, number>());

  useLayoutEffect(() => {
    ref.current?.scrollTo(0, positions.get(page) ?? 0);
  }, [page, positions]);

  function remember(): void {
    if (ref.current !== null) positions.set(page, ref.current.scrollTop);
  }

  function toTop(): void {
    ref.current?.scrollTo(0, 0);
  }

  return [ref, remember, toTop];
}
