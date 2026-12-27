import { Compass, House, LibraryBig, Mic, type LucideIcon } from 'lucide-react';
import { t } from './i18n';

export const sections = ['home', 'explore', 'library', 'podcasts'] as const;

export type Section = (typeof sections)[number];

export const sectionInfo: Readonly<
  Record<Section, { readonly title: string; readonly icon: LucideIcon }>
> = {
  home: { title: t('Головна'), icon: House },
  explore: { title: t('Огляд'), icon: Compass },
  library: { title: t('Бібліотека'), icon: LibraryBig },
  podcasts: { title: t('Подкасти'), icon: Mic },
};
