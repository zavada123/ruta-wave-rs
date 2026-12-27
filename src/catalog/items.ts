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

export type EntityKind = 'album' | 'artist' | 'playlist' | 'podcast';

/**
 * The kind of page of its own a target opens, or `null` for a page of shelves, such as Explore or
 * a list behind "Show all". Rust has the same rule.
 */
export function entityKindOf({ browseId, params }: BrowseTarget): EntityKind | null {
  if (browseId.startsWith('VL')) return 'playlist';
  if (browseId.startsWith('MPSP')) return 'podcast';
  if (browseId.startsWith('MPREb')) return 'album';
  // With parameters, a channel is a list of an artist's releases.
  return browseId.startsWith('UC') && (params ?? null) === null ? 'artist' : null;
}

/** The page choosing an item opens, or `null` when choosing it plays. */
export function pageOf({ target }: Item): BrowseTarget | null {
  return target.kind === 'song' || target.kind === 'episode' ? null : target.page;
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
  // A place of a playlist keeps its name when rows above it leave.
  return item.setVideoId ?? `${String(index)}-${id}`;
}
