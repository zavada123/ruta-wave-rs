/** Whether a letter typed here is text. */
function writing(target: EventTarget | null): boolean {
  return (
    (target instanceof HTMLInputElement && target.type !== 'range') ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * Whether Ctrl+Alt is held for a shortcut with a letter. Where the layout makes AltGr of the two
 * and has a letter there (Ukrainian ґ on U), Windows tells the page of neither, only of AltGr.
 * While something is being written, AltGr stays the letter's.
 */
export function isCtrlAlt(event: KeyboardEvent): boolean {
  if (event.ctrlKey && event.altKey) return true;
  return event.getModifierState('AltGraph') && !writing(event.target);
}
