import { useEffect } from 'react';

import { commands, type Tint } from '../bindings';
import { usePlayer } from './context';

/** Gives the window these colours, or its own where there are none. */
function paint(tint: Tint | null): void {
  const { style } = document.documentElement;
  if (tint === null) {
    style.removeProperty('--theme-base');
    style.removeProperty('--theme-header-top');
  } else {
    style.setProperty('--theme-base', tint.base);
    style.setProperty('--theme-header-top', tint.headerTop);
  }
}

/** Tints the window with the cover of the current track, while `enabled`. */
export function ArtworkTint({ enabled }: { readonly enabled: boolean }): null {
  const current = usePlayer((snapshot) => snapshot.view?.song?.artwork ?? null);
  const artwork = enabled ? current : null;

  useEffect(() => {
    if (artwork === null) {
      paint(null);
      return;
    }
    // The colours of the cover before stay until those of this one are known.
    let wanted = true;
    commands.artworkTint(artwork).then(
      (tint) => {
        if (wanted) paint(tint);
      },
      () => {
        if (wanted) paint(null);
      },
    );
    return () => {
      wanted = false;
    };
  }, [artwork]);

  return null;
}
