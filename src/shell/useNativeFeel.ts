import { useEffect } from 'react';

/** What takes the keyboard focus from a click in a web page, and not in a native app. */
const CONTROLS = 'button, [role="slider"]';

function textField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && target.type !== 'range';
}

/**
 * Takes the ways of a web page from the web view. A clicked control keeps no focus: a key pressed
 * afterwards would draw a ring around it, and space would press it again instead of playing. Tab
 * still moves the focus and shows it. The browser's menu opens in text fields only.
 */
export function useNativeFeel(): void {
  useEffect(() => {
    function onMouseDown(event: MouseEvent): void {
      if (!(event.target instanceof Element)) return;
      // What belongs to a text field, such as its list of offers, leaves the field its focus.
      if (event.target.closest('[data-keeps-focus]') !== null) {
        event.preventDefault();
        return;
      }
      if (event.target.closest(CONTROLS) === null) return;
      // Held still here, a press could not start a drag: what can be dragged lets go on release.
      if (event.target.closest('[draggable="true"]') !== null) return;
      event.preventDefault();
      // In a dialog the focus stays in it, or its keys would act on what is behind.
      const dialog = event.target.closest('dialog[tabindex]');
      if (dialog instanceof HTMLElement) dialog.focus();
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
    // A range input has to take the click to be dragged, so it lets go when the button does.
    function onPointerUp(): void {
      const focused = document.activeElement;
      const range = focused instanceof HTMLInputElement && focused.type === 'range';
      const held =
        focused instanceof HTMLButtonElement && focused.closest('[draggable="true"]') !== null;
      // Focus reached with Tab stays: the press that put it here is what is undone.
      if (focused instanceof HTMLElement && (range || (held && !focused.matches(':focus-visible'))))
        focused.blur();
    }
    // Nothing from outside is opened by dropping it on the window.
    function onDragOver(event: DragEvent): void {
      if (event.defaultPrevented || textField(event.target)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'none';
    }
    function onDrop(event: DragEvent): void {
      if (!textField(event.target)) event.preventDefault();
    }
    function onContextMenu(event: MouseEvent): void {
      // While developing, the menu is the way to the inspector.
      if (!import.meta.env.DEV && !textField(event.target)) event.preventDefault();
    }
    document.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
}
