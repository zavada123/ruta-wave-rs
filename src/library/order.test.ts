import { describe, expect, it } from 'vitest';

import type { Item } from '../bindings';
import { likedMusic } from './liked';
import { ordered, reorder } from './order';

function named(title: string): Item {
  return { ...likedMusic([]), title };
}

describe('the order of a library list', () => {
  const items = [named('Яблуко'), named('абетка'), named('Іній')];
  const titles = (list: readonly Item[]): string[] => list.map((item) => item.title);

  it('keeps the site’s own order until another is chosen', () => {
    expect(ordered(items, null)).toBe(items);
    expect(ordered(items, 'default')).toBe(items);
  });

  it('sorts by the Ukrainian alphabet both ways and leaves the list alone', () => {
    expect(titles(ordered(items, 'az'))).toEqual(['абетка', 'Іній', 'Яблуко']);
    expect(titles(ordered(items, 'za'))).toEqual(['Яблуко', 'Іній', 'абетка']);
    expect(titles(items)).toEqual(['Яблуко', 'абетка', 'Іній']);
  });

  it('asks the site only for an order it offers and does not show already', () => {
    const offered = [
      { title: 'Recently saved', token: 'first', selected: true },
      { title: 'A to Z', token: 'second', selected: false },
    ];
    expect(reorder(offered, 'A to Z')?.token).toBe('second');
    expect(reorder(offered, 'Recently saved')).toBeNull();
    expect(reorder(offered, 'az')).toBeNull();
    expect(reorder(offered, null)).toBeNull();
  });
});
