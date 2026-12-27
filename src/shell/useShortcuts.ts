import { useEffect, type RefObject } from 'react';

import type { NavigationAction } from '../navigation';
import { sections } from '../sections';
import type { Notices } from './notices';
import type { SearchHandle } from './SearchBox';

/** The action a key stands for. Uses physical keys, so it works with a Ukrainian layout too. */
function keyAction(event: KeyboardEvent): NavigationAction | 'search' | null {
  if (event.altKey && !event.ctrlKey) {
    if (event.code === 'ArrowLeft') return { type: 'back' };
    if (event.code === 'ArrowRight') return { type: 'forward' };
    return null;
  }
  if (!event.ctrlKey || event.altKey || event.shiftKey) return null;
  if (event.code === 'BracketLeft') return { type: 'back' };
  if (event.code === 'BracketRight') return { type: 'forward' };
  if (event.code === 'KeyL' || event.code === 'KeyF') return 'search';
  const section = sections.find((_, index) => event.code === `Digit${String(index + 1)}`);
  return section === undefined ? null : { type: 'select', section };
}

/** Whether the key belongs to a field being typed in. */
function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function useShortcuts(
  dispatch: (action: NavigationAction) => void,
  search: RefObject<SearchHandle | null>,
  notices: Notices,
): void {
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      const undo = event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyZ';
      if (undo && !typing(event.target) && notices.snapshot()?.undoable === true) {
        event.preventDefault();
        notices.undo();
        return;
      }
      const action = keyAction(event);
      if (action === null) return;
      event.preventDefault();
      if (action === 'search') search.current?.open();
      else dispatch(action);
    }
    // The side buttons of a mouse go back and forward.
    function onMouse(event: MouseEvent): void {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      dispatch({ type: event.button === 3 ? 'back' : 'forward' });
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, [dispatch, search, notices]);
}
