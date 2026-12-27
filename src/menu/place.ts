import type { MenuAnchor } from './context';

const MARGIN = 8;

/** Puts an open popover at its anchor, inside the window. */
export function placeAt(element: HTMLElement, at: MenuAnchor): void {
  const { width, height } = element.getBoundingClientRect();
  const left = at.alignRight ? at.x - width : at.x;
  const top = at.y + height > window.innerHeight - MARGIN ? at.above - height : at.y;
  element.style.left = `${String(Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN)))}px`;
  element.style.top = `${String(Math.max(MARGIN, top))}px`;
}

/** Where a popover goes under a button. */
export function anchorUnder(button: HTMLElement, byKeyboard: boolean): MenuAnchor {
  const box = button.getBoundingClientRect();
  return {
    x: box.right,
    y: box.bottom + 4,
    above: box.top - 4,
    alignRight: true,
    byKeyboard,
    opener: button,
  };
}
