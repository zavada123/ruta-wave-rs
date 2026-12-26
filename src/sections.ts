import { Compass, House, LibraryBig, Mic, type LucideIcon } from 'lucide-react';

export const sections = ['home', 'explore', 'library', 'podcasts'] as const;

export type Section = (typeof sections)[number];

export const sectionInfo: Readonly<
  Record<Section, { readonly title: string; readonly icon: LucideIcon }>
> = {
  home: { title: 'Головна', icon: House },
  explore: { title: 'Огляд', icon: Compass },
  library: { title: 'Бібліотека', icon: LibraryBig },
  podcasts: { title: 'Подкасти', icon: Mic },
};
