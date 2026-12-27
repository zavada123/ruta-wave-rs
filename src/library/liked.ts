import type { Item } from '../bindings';
import { pageOf } from '../catalog/items';
import { t } from '../i18n';

export const likedBrowseId = 'VLLM';
export const likedPlaylistId = 'LM';
export const likedTitle = t('Вподобана музика');

export function isLiked(item: Item): boolean {
  return pageOf(item)?.browseId === likedBrowseId;
}

/** The liked songs, which every account has even where the site leaves them out of a list. */
export function likedMusic(items: readonly Item[]): Item {
  const listed = items.find(isLiked);
  return {
    target: {
      kind: 'playlist',
      page: { browseId: likedBrowseId, params: null },
      playlistId: likedPlaylistId,
    },
    title: likedTitle,
    subtitle: t('Створено автоматично'),
    artists: [],
    album: null,
    thumbnail: listed?.thumbnail ?? null,
    explicit: false,
    duration: null,
    rank: null,
    stripe: null,
    available: true,
    description: null,
    played: null,
  };
}
