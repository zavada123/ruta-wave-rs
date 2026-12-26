import { useEffect } from 'react';

import type { Command } from '../bindings';
import type { PlayerStore } from './store';
import { VOLUME_STEP } from './VolumeControl';

const SKIP = 10_000;

/** Whether the keys belong to what has the focus. */
function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type !== 'range';
}

function commandOf(event: KeyboardEvent, store: PlayerStore): Command | null {
  if (event.code === 'Space' && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    // On a button or a field, space does what it does there.
    const free = !(
      event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement
    );
    return free && !event.repeat ? { kind: 'toggle' } : null;
  }
  if (!event.ctrlKey) return null;
  if (event.altKey) return event.code === 'ArrowDown' ? { kind: 'toggleMute' } : null;
  const arrow = event.code.startsWith('Arrow');
  if (arrow && typing(event.target)) return null;
  if (event.shiftKey) {
    if (event.code === 'ArrowLeft') return { kind: 'seekBy', ms: -SKIP };
    return event.code === 'ArrowRight' ? { kind: 'seekBy', ms: SKIP } : null;
  }
  const view = store.snapshot().view;
  const level = view?.muted === true ? 0 : (view?.volume ?? 100);
  switch (event.code) {
    case 'ArrowLeft':
      return { kind: 'previous' };
    case 'ArrowRight':
      return { kind: 'next' };
    case 'ArrowUp':
      return { kind: 'setVolume', level: Math.min(level + VOLUME_STEP, 100) };
    case 'ArrowDown':
      return { kind: 'setVolume', level: Math.max(level - VOLUME_STEP, 0) };
    case 'KeyR':
      return { kind: 'cycleRepeat' };
    case 'KeyS':
      return { kind: 'toggleShuffle' };
    default:
      return null;
  }
}

/** The keys of the original, with Ctrl for the Mac's command key. */
export function usePlayerShortcuts(store: PlayerStore): void {
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      // Without a track these keys are left to the page.
      const view = store.snapshot().view;
      if ((view?.song ?? null) === null && store.snapshot().pending === null) return;
      const command = commandOf(event, store);
      if (command === null) return;
      event.preventDefault();
      store.command(command);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [store]);
}
