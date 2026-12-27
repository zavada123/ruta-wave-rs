import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';

import { useOpen } from '../catalog/open';
import type { Navigation, NavigationAction, PlayerPageState } from '../navigation';
import { usePlayer } from '../player/context';
import { useCurrentDetails, type TrackStores } from '../player/tracks';
import { usePlaylistPrompts } from '../playlists/context';

/** How long a page opened to show the playing track has to draw its rows. */
const REVEAL_WAIT = 5000;

const playingRow = '.content .track[data-current]';

function show(row: Element): void {
  row.scrollIntoView({ block: 'center' });
}

/** Brings the playing row of the page into view once it is there. */
function reveal(): void {
  const content = document.querySelector('.content');
  if (content === null) return;
  const watch = new MutationObserver(() => {
    const row = document.querySelector(playingRow);
    if (row === null) return;
    watch.disconnect();
    show(row);
  });
  watch.observe(content, { childList: true, subtree: true });
  window.setTimeout(() => {
    watch.disconnect();
  }, REVEAL_WAIT);
}

/** Whether a dialog or a list over the page has the keys. */
function covered(): boolean {
  return document.querySelector('dialog[open], [popover]:popover-open') !== null;
}

/**
 * The player over the whole screen. Leaving it puts the player page back as it was, and closing
 * the page leaves it too.
 */
function useFullScreen(
  page: PlayerPageState,
  dispatch: (action: NavigationAction) => void,
): () => void {
  const [before, setBefore] = useState<PlayerPageState | null>(null);
  if (before !== null && !page.open) setBefore(null);
  const full = before !== null;
  useEffect(() => {
    if (!full) return undefined;
    const window = getCurrentWindow();
    void window.setFullscreen(true);
    return () => {
      void window.setFullscreen(false);
    };
  }, [full]);
  function leave(): void {
    if (before === null) return;
    setBefore(null);
    if (!before.open) dispatch({ type: 'closePlayer' });
    else dispatch({ type: 'playerTab', tab: before.tab });
  }
  useEffect(() => {
    if (!full) return undefined;
    function onEscape(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented || covered()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      leave();
    }
    window.addEventListener('keydown', onEscape, true);
    return () => {
      window.removeEventListener('keydown', onEscape, true);
    };
  });
  return () => {
    if (full) {
      leave();
      return;
    }
    setBefore(page);
    if (!page.open) dispatch({ type: 'togglePlayer', tab: null });
  };
}

interface Props {
  readonly navigation: Navigation;
  readonly dispatch: (action: NavigationAction) => void;
  readonly stores: TrackStores;
}

/** The original's keys for the window: the player page, the playing track, a new playlist. */
export function WindowShortcuts({ navigation, dispatch, stores }: Props): null {
  const playing = usePlayer(
    (snapshot) => snapshot.pending !== null || (snapshot.view?.song ?? null) !== null,
  );
  const { create } = usePlaylistPrompts();
  const open = useOpen();
  const { state } = useCurrentDetails(stores);
  const toggleFullScreen = useFullScreen(navigation.playerPage, dispatch);

  function showCurrent(): void {
    dispatch({ type: 'closePlayer' });
    const row = document.querySelector(playingRow);
    if (row !== null) {
      show(row);
      return;
    }
    const details = state?.status === 'loaded' ? state.data : null;
    const source = details?.source ?? null;
    if (source === null) {
      dispatch({ type: 'togglePlayer', tab: 'upNext' });
      return;
    }
    open(source, details?.playingFrom ?? '');
    reveal();
  }

  function onKey(event: KeyboardEvent): void {
    if (!event.ctrlKey || event.repeat || event.defaultPrevented || covered()) return;
    const { code, altKey, shiftKey } = event;
    let act: (() => void) | null = null;
    if (!altKey && !shiftKey && code === 'KeyN') {
      act = () => {
        create([]);
      };
    } else if (playing) {
      // The rest is about the playing track.
      if (!altKey && !shiftKey && code === 'KeyP') {
        act = () => {
          dispatch({ type: 'togglePlayer', tab: null });
        };
      } else if (altKey && !shiftKey && code === 'KeyU') {
        act = () => {
          dispatch({ type: 'togglePlayer', tab: 'upNext' });
        };
      } else if (!altKey && shiftKey && code === 'KeyF') act = toggleFullScreen;
      else if (!altKey && !shiftKey && code === 'KeyJ') act = showCurrent;
    }
    if (act === null) return;
    event.preventDefault();
    act();
  }

  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });
  return null;
}
