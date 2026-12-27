import { Channel } from '@tauri-apps/api/core';
import { useEffect, useEffectEvent } from 'react';

import { commands, type BrowseId, type MusicLink } from './bindings';
import { chartsPage, moodsPage, newReleasesPage } from './catalog/items';

/** How a page a link opens is named, where the page does not name itself. */
export function linkedTitle(browseId: BrowseId): string {
  if (browseId === newReleasesPage) return 'Нові релізи';
  if (browseId === chartsPage) return 'Чарти';
  return browseId === moodsPage ? 'Настрої та жанри' : '';
}

/**
 * Takes the links that ask the app to open something. Not before `ready`: what some of them
 * lead to depends on who is signed in, and until then they wait.
 */
export function useLinks(ready: boolean, open: (link: MusicLink) => void): void {
  const handle = useEffectEvent(open);
  useEffect(() => {
    if (!ready) return;
    const links = new Channel<MusicLink>((link) => {
      handle(link);
    });
    commands.linksSubscribe(links).catch(() => {
      // Only a page on its way out cannot ask, and it has no use for a link.
    });
  }, [ready]);
}
