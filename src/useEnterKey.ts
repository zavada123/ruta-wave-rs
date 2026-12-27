import { useEffect } from 'react';

/**
 * Enter for what was picked with the mouse. A click leaves no focus behind (see useNativeFeel),
 * so the key arrives at the page.
 */
export function useEnterKey(picked: boolean, action: () => void): void {
  useEffect(() => {
    if (!picked) return;
    function onEnter(event: KeyboardEvent): void {
      if (event.key !== 'Enter' || event.repeat || event.target !== document.body) return;
      event.preventDefault();
      action();
    }
    window.addEventListener('keydown', onEnter);
    return () => {
      window.removeEventListener('keydown', onEnter);
    };
  }, [picked, action]);
}
