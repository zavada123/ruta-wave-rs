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
