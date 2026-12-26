import type { Item } from '../bindings';

/** Whether a track answers to what was typed: by its name, its artists or its album. */
export function matches(item: Item, filter: string): boolean {
  const wanted = filter.trim().toLocaleLowerCase();
  if (wanted === '') return true;
  return [item.title, ...item.artists.map((artist) => artist.name), item.album?.name ?? '']
    .join('\n')
    .toLocaleLowerCase()
    .includes(wanted);
}
