import { useCallback, useEffect, useState } from 'react';

interface Edges {
  readonly atStart: boolean;
  readonly atEnd: boolean;
}

const still: Edges = { atStart: true, atEnd: true };

/** What the arrows of a sideways list need to know. */
export interface Arrows {
  readonly overflows: boolean;
  readonly atStart: boolean;
  readonly atEnd: boolean;
  /** One screenful back (-1) or forward (1). */
  readonly scroll: (direction: -1 | 1) => void;
}

/** The first goes on the element that scrolls sideways, the second to its arrows. */
export function useScroller(): readonly [(element: HTMLElement | null) => void, Arrows] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [edges, setEdges] = useState(still);
  // Where an arrow is still scrolling to, so that a second press goes on from there.
  const [goals] = useState(() => new WeakMap<HTMLElement, number>());
  const attach = useCallback((node: HTMLElement | null) => {
    setElement(node);
  }, []);

  useEffect(() => {
    if (element === null) return;
    const update = (): void => {
      const atStart = element.scrollLeft <= 1;
      const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 1;
      setEdges((old) =>
        old.atStart === atStart && old.atEnd === atEnd ? old : { atStart, atEnd },
      );
    };
    const arrived = (): void => {
      goals.delete(element);
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    element.addEventListener('scrollend', arrived);
    const sizes = new ResizeObserver(update);
    sizes.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      element.removeEventListener('scrollend', arrived);
      sizes.disconnect();
    };
  }, [element, goals]);

  function scroll(direction: -1 | 1): void {
    if (element === null) return;
    const gap = Number.parseFloat(getComputedStyle(element).columnGap);
    const step = element.clientWidth + (Number.isNaN(gap) ? 0 : gap);
    const from = goals.get(element) ?? element.scrollLeft;
    const end = element.scrollWidth - element.clientWidth;
    const goal = Math.min(Math.max(from + direction * step, 0), end);
    goals.set(element, goal);
    element.scrollTo({
      left: goal,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  return [attach, { overflows: !(edges.atStart && edges.atEnd), ...edges, scroll }];
}
