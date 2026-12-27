import { useState } from 'react';

/** A choice remembered between starts. A value that fails `accepts` counts as none. */
export function useStored(
  key: string,
  accepts: (value: string) => boolean,
): readonly [string | null, (value: string) => void] {
  const [value, setValue] = useState(() => {
    const stored = window.localStorage.getItem(key);
    return stored !== null && accepts(stored) ? stored : null;
  });
  function store(next: string): void {
    window.localStorage.setItem(key, next);
    setValue(next);
  }
  return [value, store];
}

/**
 * Signing out clears all that the web view stores. This reads the interface's own choices, all
 * but `left`, and answers how to put them back.
 */
export function keepStored(left: readonly string[]): () => void {
  const kept = Array.from({ length: window.localStorage.length }, (_, index) =>
    window.localStorage.key(index),
  ).flatMap((key) => {
    if (key === null || left.includes(key)) return [];
    const value = window.localStorage.getItem(key);
    return value === null ? [] : [[key, value] as const];
  });
  return () => {
    for (const [key, value] of kept) window.localStorage.setItem(key, value);
  };
}
