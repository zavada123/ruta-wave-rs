import type { LibrarySection } from '../bindings';

export const librarySections = [
  'playlists',
  'songs',
  'albums',
  'artists',
  'subscriptions',
] as const satisfies readonly LibrarySection[];

export const librarySectionInfo: Readonly<
  Record<LibrarySection, { readonly title: string; readonly empty: string }>
> = {
  playlists: { title: 'Плейлисти', empty: 'Тут з’являтимуться ваші плейлисти.' },
  songs: { title: 'Пісні', empty: 'Тут з’являться пісні, які вам подобаються.' },
  albums: { title: 'Альбоми', empty: 'Тут з’являться збережені альбоми.' },
  artists: { title: 'Виконавці', empty: 'Тут з’являться виконавці, яких ви слухаєте.' },
  subscriptions: {
    title: 'Підписки',
    empty: 'Тут з’являться виконавці, на яких ви підписані.',
  },
};

export function isLibrarySection(value: string | null): value is LibrarySection {
  return librarySections.some((section) => section === value);
}
