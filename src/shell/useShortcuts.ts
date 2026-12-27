import { useEffect, type RefObject } from 'react';

import type { NavigationAction } from '../navigation';
import { sections } from '../sections';
import type { Notices } from './notices';
import type { SearchHandle } from './SearchBox';

/** What a key opens that is not a page. */
type Opened = 'search' | 'find' | Panel;

/** The settings, over the app, and the mini player, in a window of its own. */
export type Panel = 'settings' | 'mini';

/** How far a sideways sweep on the touchpad goes before it is a step back or forward. */
const SWIPE = 240;
/** A sweep is over once the wheel has rested this long. */
const SWIPE_REST = 200;

/** Whether a dialog or a list over the page has the keys and the wheel. */
export function covered(): boolean {
  return document.querySelector('dialog[open], [popover]:popover-open') !== null;
}

/** Whether something under the pointer still has room to scroll that way. */
function scrollsSideways(target: EventTarget | null, towards: number): boolean {
  let element = target instanceof Element ? target : null;
  for (; element !== null; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth) continue;
    const { overflowX } = getComputedStyle(element);
    if (overflowX !== 'auto' && overflowX !== 'scroll') continue;
    const end = element.scrollWidth - element.clientWidth;
    if (towards < 0 ? element.scrollLeft > 0 : element.scrollLeft < end - 1) return true;
  }
  return false;
}

/** Two fingers swept to the right go back, to the left forward, as in a browser. */
function useSwipe(dispatch: (action: NavigationAction) => void): void {
  useEffect(() => {
    let swept = 0;
    let over = false;
    let last = -Infinity;
    function onWheel(event: WheelEvent): void {
      const rested = event.timeStamp - last > SWIPE_REST;
      last = event.timeStamp;
      if (rested) {
        swept = 0;
        // What starts as a scroll, or over something that scrolls, stays one to its end.
        over =
          event.ctrlKey ||
          Math.abs(event.deltaX) <= Math.abs(event.deltaY) ||
          covered() ||
          scrollsSideways(event.target, event.deltaX);
      }
      if (over) return;
      swept += event.deltaX;
      if (Math.abs(swept) < SWIPE) return;
      over = true;
      dispatch({ type: swept < 0 ? 'back' : 'forward' });
    }
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
    };
  }, [dispatch]);
}

/** The action a key stands for. Uses physical keys, so it works with a Ukrainian layout too. */
function keyAction(event: KeyboardEvent): NavigationAction | Opened | null {
  if (event.altKey && !event.ctrlKey) {
    if (event.code === 'ArrowLeft') return { type: 'back' };
    if (event.code === 'ArrowRight') return { type: 'forward' };
    return null;
  }
  if (event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'KeyM') return 'mini';
  if (!event.ctrlKey || event.altKey || event.shiftKey) return null;
  if (event.code === 'BracketLeft') return { type: 'back' };
  if (event.code === 'BracketRight') return { type: 'forward' };
  if (event.code === 'KeyL') return 'search';
  if (event.code === 'KeyF') return 'find';
  if (event.code === 'Comma') return 'settings';
  const section = sections.find((_, index) => event.code === `Digit${String(index + 1)}`);
  return section === undefined ? null : { type: 'select', section };
}

/** The page's own filter, when it has one that can be typed in. */
function pageFilter(): HTMLInputElement | null {
  const filter = document.querySelector<HTMLInputElement>('.content input.filter');
  return filter?.closest('[inert]') === null ? filter : null;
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
  onPanel: (panel: Panel) => void,
): void {
  useSwipe(dispatch);
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      // Ctrl+Z takes back, Ctrl+Shift+Z and Ctrl+Y do again. In a field they are the text's.
      if (event.ctrlKey && !event.altKey && !typing(event.target)) {
        const back = !event.shiftKey && event.code === 'KeyZ';
        const again = event.shiftKey ? event.code === 'KeyZ' : event.code === 'KeyY';
        if ((back && notices.undo()) || (again && notices.redo())) {
          event.preventDefault();
          return;
        }
      }
      const action = keyAction(event);
      if (action === null) return;
      event.preventDefault();
      // Ctrl+F looks through the page first, then everywhere.
      const filter = action === 'find' ? pageFilter() : null;
      if (filter !== null) {
        filter.focus();
        filter.select();
      } else if (action === 'search' || action === 'find') search.current?.open();
      else if (action === 'settings' || action === 'mini') onPanel(action);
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
  }, [dispatch, search, notices, onPanel]);
}
