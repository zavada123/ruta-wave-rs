import type { LibrarySection } from '../bindings';
import { t } from '../i18n';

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
  playlists: { title: t('Плейлисти'), empty: t('Тут з’являтимуться ваші плейлисти.') },
  songs: { title: t('Пісні'), empty: t('Тут з’являться пісні, які вам подобаються.') },
  albums: { title: t('Альбоми'), empty: t('Тут з’являться збережені альбоми.') },
  artists: { title: t('Виконавці'), empty: t('Тут з’являться виконавці, яких ви слухаєте.') },
  subscriptions: {
    title: t('Підписки'),
    empty: t('Тут з’являться виконавці, на яких ви підписані.'),
  },
};

export function isLibrarySection(value: string | null): value is LibrarySection {
  return librarySections.some((section) => section === value);
}
