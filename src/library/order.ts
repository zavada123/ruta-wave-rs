import type { Item, LibrarySort } from '../bindings';

/** The app's own orders, for the parts the site offers none for. */
export const localOrders = [
  { value: 'default', title: 'Типовий порядок' },
  { value: 'az', title: 'А → Я' },
  { value: 'za', title: 'Я → А' },
] as const;

/** The remembered order among the site's, when asking for it again is needed. */
export function reorder(
  offered: readonly LibrarySort[],
  chosen: string | null,
): LibrarySort | null {
  return offered.find((sort) => sort.title === chosen && !sort.selected) ?? null;
}

export function ordered(items: readonly Item[], chosen: string | null): readonly Item[] {
  if (chosen !== 'az' && chosen !== 'za') return items;
  const direction = chosen === 'az' ? 1 : -1;
  return items.toSorted(
    (first, second) => direction * first.title.localeCompare(second.title, 'uk'),
  );
}
