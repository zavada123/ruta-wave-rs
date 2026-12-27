import type { Credit, Item, Repeat } from '../bindings';
import { t } from '../i18n';

/** Where the thing stands that a menu is about; the list of actions follows from it. */
export type ItemPlace =
  | 'plain'
  | 'ownPlaylistRow'
  | 'historyRow'
  | 'queueRow'
  | 'playerBar'
  | 'sidebarPlaylist'
  | 'header'
  /** The player bar while a start waits for a call to end. */
  | 'heldStart';

/** What a menu is about, with what only the list around it can do. */
export interface MenuSubject {
  readonly item: Item;
  readonly place: ItemPlace;
  /** Changes the name and the rest of one's own playlist, for its page's header. */
  readonly edit?: () => void;
  /** Rates everything a page lists, for its header; absent while the list is filtered. */
  readonly rateAll?: (rating: 'like' | 'dislike') => void;
  /** Takes it out of the history, the queue or one's own playlist. */
  readonly remove?: () => void;
  /** Moves a queue row to right after the playing one. */
  readonly playNext?: () => void;
  /** Gives up starting the track when the call that holds it ends. */
  readonly dontResume?: () => void;
  /** What the bar has no room to show as buttons: the menu carries them then. */
  readonly modes?: { readonly repeat: Repeat; readonly shuffle: boolean };
}

export type MenuAction =
  | 'play'
  | 'open'
  | 'shuffle'
  | 'startRadio'
  | 'playNext'
  | 'addToQueue'
  | 'addToPlaylist'
  | 'saveToLibrary'
  | 'removeFromLibrary'
  | 'removeFromQueue'
  | 'removeFromHistory'
  | 'removeFromPlaylist'
  | 'deletePlaylist'
  | 'removeOrDelete'
  | 'editPlaylist'
  | 'goToAlbum'
  | 'goToArtist'
  | 'like'
  | 'likeAll'
  | 'dislikeAll'
  | 'copyLink'
  | 'share'
  | 'openPlayer'
  | 'dontResume'
  | 'repeatOff'
  | 'repeatAll'
  | 'repeatOne'
  | 'shuffleOff'
  | 'shuffleOn';

export const actionTitles: Readonly<Record<MenuAction, string>> = {
  play: t('Відтворити'),
  open: t('Відкрити'),
  shuffle: t('Перемішати'),
  startRadio: t('Запустити радіо'),
  playNext: t('Грати наступною'),
  addToQueue: t('Додати до черги'),
  addToPlaylist: t('Додати до плейлиста…'),
  saveToLibrary: t('Зберегти в бібліотеку'),
  removeFromLibrary: t('Видалити з бібліотеки'),
  removeFromQueue: t('Видалити з черги'),
  removeFromHistory: t('Прибрати з історії'),
  removeFromPlaylist: t('Видалити з плейлиста'),
  deletePlaylist: t('Видалити плейлист…'),
  removeOrDelete: t('Прибрати з бібліотеки або видалити…'),
  editPlaylist: t('Редагувати плейлист…'),
  goToAlbum: t('Перейти до альбому'),
  goToArtist: t('Перейти до виконавця'),
  like: t('Подобається'),
  likeAll: t('Вподобати все'),
  dislikeAll: t('Не подобається все'),
  copyLink: t('Скопіювати посилання'),
  share: t('Поділитися'),
  openPlayer: t('Відкрити сторінку програвача'),
  dontResume: t('Не вмикати після дзвінка'),
  repeatOff: t('Повтор: вимкнено'),
  repeatAll: t('Повтор: усі'),
  repeatOne: t('Повтор: один'),
  shuffleOff: t('Перемішати'),
  shuffleOn: t('Не перемішувати'),
};

const repeatActions: Readonly<Record<Repeat, MenuAction>> = {
  off: 'repeatOff',
  all: 'repeatAll',
  one: 'repeatOne',
};

/** Whether an action changes the queue, which needs one and no advertisement. */
export function changesQueue(action: MenuAction): boolean {
  return action === 'playNext' || action === 'addToQueue' || action === 'removeFromQueue';
}

/** The artists with a page, each once, in the order named. */
export function artistsOf({ artists }: Item): Credit[] {
  const seen = new Set<string>();
  return artists.filter(({ page }) => {
    if (seen.has(page.browseId)) return false;
    seen.add(page.browseId);
    return true;
  });
}

function goingTo(item: Item): MenuAction[] {
  const result: MenuAction[] = [];
  if ((item.album ?? null) !== null) result.push('goToAlbum');
  if (item.artists.length > 0) result.push('goToArtist');
  return result;
}

function ofSong({ item, place, remove, playNext }: MenuSubject): MenuAction[] {
  if (place === 'playerBar') return ['startRadio', 'addToPlaylist', ...goingTo(item)];
  if (place === 'queueRow') {
    return [
      ...(playNext !== undefined && item.available ? (['playNext'] as const) : []),
      ...(remove !== undefined ? (['removeFromQueue'] as const) : []),
      ...(item.available ? (['addToPlaylist'] as const) : []),
      ...goingTo(item),
      'like',
    ];
  }
  return [
    ...(item.available
      ? (['play', 'startRadio', 'playNext', 'addToQueue', 'addToPlaylist'] as const)
      : []),
    ...(place === 'ownPlaylistRow' && remove !== undefined
      ? (['removeFromPlaylist'] as const)
      : []),
    ...(place === 'historyRow' && remove !== undefined ? (['removeFromHistory'] as const) : []),
    ...goingTo(item),
  ];
}

function ofKind(subject: MenuSubject): MenuAction[] {
  const { item, place } = subject;
  switch (item.target.kind) {
    case 'song':
      return ofSong(subject);
    case 'episode':
      return item.available ? ['play'] : [];
    case 'album':
    case 'playlist':
      if (place === 'header') {
        return [
          'playNext',
          'addToQueue',
          ...(subject.rateAll ? (['likeAll', 'dislikeAll'] as const) : []),
          ...(subject.edit ? (['editPlaylist'] as const) : []),
        ];
      }
      if (place === 'sidebarPlaylist') return ['play', 'shuffle', 'playNext', 'addToQueue'];
      return ['open', 'play', 'startRadio', 'playNext', 'addToQueue'];
    case 'artist':
      return ['open', 'shuffle', 'startRadio'];
    case 'podcast':
      return ['open', 'play'];
    case 'link':
      return ['open'];
  }
}

/**
 * How a list of the side is let go: one's own is deleted, another's only leaves the library,
 * and `either` says that it is not yet known which.
 */
export type Removal = 'delete' | 'remove' | 'either';

const removalActions: Readonly<Record<Removal, MenuAction>> = {
  delete: 'deletePlaylist',
  remove: 'removeFromLibrary',
  either: 'removeOrDelete',
};

/**
 * The actions of the original's menu for what and where this is, in its order. `kept` says
 * whether the library has it, and is `null` where it can be neither kept nor given up.
 */
export function actionsFor(
  subject: MenuSubject,
  link: string | null,
  kept: boolean | null = null,
  removal: Removal | null = null,
): MenuAction[] {
  // The track is not up yet: there is nothing else to do with it.
  if (subject.place === 'heldStart') return ['dontResume'];
  const result = ofKind(subject);
  if (kept !== null) result.push(kept ? 'removeFromLibrary' : 'saveToLibrary');
  if (link !== null) {
    // A page's own header has a button of its own for copying.
    if (subject.place !== 'header') result.push('copyLink');
    result.push('share');
  }
  if (subject.modes !== undefined) {
    const { repeat, shuffle } = subject.modes;
    result.push(repeatActions[repeat], shuffle ? 'shuffleOn' : 'shuffleOff');
  }
  if (subject.place === 'playerBar') result.push('openPlayer');
  if (subject.dontResume !== undefined) result.push('dontResume');
  if (removal !== null) result.push(removalActions[removal]);
  return result;
}
