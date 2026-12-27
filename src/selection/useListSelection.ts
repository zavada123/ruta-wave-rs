import { useEffect, useState, type RefObject } from 'react';

import { clicked, everything, moved, nothing, type Click, type Selection } from './selection';

export interface ListSelection {
  /** The picked keys that are still in the list, in its order. */
  readonly picked: readonly string[];
  readonly isPicked: (key: string) => boolean;
  /** The row Enter acts on. */
  readonly cursor: string | null;
  readonly click: (key: string, click: Click) => void;
  readonly clear: () => void;
}

interface Acts {
  /** What the Delete key takes out; absent where nothing can be. */
  readonly remove?: ((keys: readonly string[]) => void) | undefined;
  /** What Ctrl+Alt with an arrow moves up or down; absent where the order is not one's own. */
  readonly move?: ((keys: readonly string[], up: boolean) => void) | undefined;
}

/** Whether a key press is meant for this list: from inside it, or from nowhere while it has a pick. */
function meant(event: KeyboardEvent, list: HTMLElement, picking: boolean): boolean {
  if (event.defaultPrevented || list.closest('[inert]') !== null) return false;
  const { target } = event;
  if (target === document.body) return picking;
  return (
    target instanceof HTMLElement &&
    list.contains(target) &&
    target.closest('input, textarea, select') === null
  );
}

/**
 * Picking several rows of a list with the mouse and the keyboard. `list` is the element that
 * holds the rows, each marked with `data-key`.
 */
export function useListSelection(
  list: RefObject<HTMLElement | null>,
  order: readonly string[],
  { remove, move }: Acts = {},
): ListSelection {
  const [selection, setSelection] = useState<Selection>(nothing);
  const picked = order.filter((key) => selection.keys.has(key));
  const cursor =
    selection.cursor !== null && selection.keys.has(selection.cursor) ? selection.cursor : null;

  function onKey(event: KeyboardEvent): void {
    const element = list.current;
    if (element === null || !meant(event, element, picked.length > 0)) return;
    const command = event.ctrlKey || event.metaKey;
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (event.altKey) {
      if (!command || !vertical || !move || picked.length === 0) return;
      event.preventDefault();
      move(picked, event.key === 'ArrowUp');
    } else if (vertical && !command) {
      event.preventDefault();
      const next = moved(selection, event.key === 'ArrowUp', event.shiftKey, order);
      setSelection(next);
      const row = element.querySelector(`[data-key="${CSS.escape(next.cursor ?? '')}"]`);
      row?.scrollIntoView({ block: 'nearest' });
      // A focused row hands the focus on, so that it is read out.
      if (event.target !== document.body) row?.querySelector<HTMLElement>('.play-cover')?.focus();
    } else if (event.code === 'KeyA' && command && !event.shiftKey) {
      event.preventDefault();
      setSelection(everything(order));
    } else if (event.key === 'Escape' && picked.length > 0) {
      event.preventDefault();
      setSelection(nothing);
    } else if (event.key === 'Delete' && !event.repeat && remove && picked.length > 0) {
      event.preventDefault();
      remove(picked);
      setSelection(nothing);
    }
  }

  useEffect(() => {
    // Before the player's keys: a pick has a use of its own for some of them.
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  });

  return {
    picked,
    cursor,
    isPicked: (key) => selection.keys.has(key),
    click: (key, click) => {
      setSelection((current) => clicked(current, key, click, order));
    },
    clear: () => {
      setSelection(nothing);
    },
  };
}
