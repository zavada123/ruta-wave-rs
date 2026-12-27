import { useEffect } from 'react';

/**
 * A key for what was picked with the mouse. A click leaves no focus behind (see useNativeFeel),
 * so the key arrives at the page.
 */
export function usePickedKey(key: 'Enter' | 'Delete', picked: boolean, action: () => void): void {
  useEffect(() => {
    if (!picked) return;
    function onKey(event: KeyboardEvent): void {
      if (event.key !== key || event.repeat || event.target !== document.body) return;
      event.preventDefault();
      action();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [key, picked, action]);
}
