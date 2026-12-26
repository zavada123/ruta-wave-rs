import { ChartLine, ListMusic, Smile, type LucideIcon } from 'lucide-react';

import type { BrowseTarget, Item, Shelf } from '../bindings';

export const homePage = 'FEmusic_home';
export const explorePage = 'FEmusic_explore';
export const newReleasesPage = 'FEmusic_new_releases';
export const chartsPage = 'FEmusic_charts';
export const moodsPage = 'FEmusic_moods_and_genres';
export const moodPage = 'FEmusic_moods_and_genres_category';

export type RowDensity = 'compact' | 'detailed' | 'numbered';

/** The icon of one of the three tiles on top of Explore. */
export function tileIcon(browseId: string): LucideIcon | null {
  switch (browseId) {
    case newReleasesPage:
      return ListMusic;
    case chartsPage:
      return ChartLine;
    case moodsPage:
      return Smile;
    default:
      return null;
  }
}

export interface LinkItem {
  readonly title: string;
  readonly page: BrowseTarget;
  readonly stripe: number | null;
}

/** The buttons of a shelf that holds nothing else, or `null`. */
export function linksOf(shelf: Shelf): LinkItem[] | null {
  const links = shelf.items.flatMap((item) =>
    item.target.kind === 'link'
      ? [{ title: item.title, page: item.target.page, stripe: item.stripe ?? null }]
      : [],
  );
  return links.length === shelf.items.length ? links : null;
}

/** Albums, playlists, podcasts and artists have pages of their own, which are not built yet. */
export function canOpen({ browseId, params }: BrowseTarget): boolean {
  if (['VL', 'MPSP', 'MPREb'].some((prefix) => browseId.startsWith(prefix))) return false;
  // A channel with parameters is a list of an artist's releases, not the artist page.
  return !browseId.startsWith('UC') || (params !== null && params !== undefined);
}

/** The line under the title of a row: the artists, or what the site says about it. */
export function byline(item: Item, density: RowDensity): string | null {
  const names = item.artists.map((artist) => artist.name).join(', ');
  if (names !== '') return names;
  const subtitle = item.subtitle ?? null;
  const album = item.album?.name;
  // A detailed row has a column of its own for the album.
  if (density !== 'detailed' || album === undefined || subtitle === null) return subtitle;
  const kept = subtitle.split(' • ').filter((part) => part !== album);
  return kept.length === 0 ? null : kept.join(' • ');
}

/** Stable enough to key a list; two equal entries are told apart by their place. */
export function itemKey(item: Item, index: number): string {
  const target = item.target;
  const id =
    'videoId' in target ? target.videoId : `${target.page.browseId}${target.page.params ?? ''}`;
  return `${String(index)}-${id}`;
}
