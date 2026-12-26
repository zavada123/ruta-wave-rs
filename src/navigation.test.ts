import { expect, test } from 'vitest';

import {
  canGoBack,
  canGoForward,
  currentRoute,
  historyLimit,
  initialNavigation,
  navigate,
  searchQuery,
  type Navigation,
  type NavigationAction,
} from './navigation';

function run(...actions: NavigationAction[]): Navigation {
  return actions.reduce(navigate, initialNavigation);
}

const chartsRoute = {
  kind: 'browse',
  target: { browseId: 'FEmusic_charts' },
  title: 'Чарти',
} as const;
const charts: NavigationAction = { type: 'open', route: chartsRoute };

const search = (filter: string | null): NavigationAction => ({
  type: 'replace',
  route: { kind: 'search', query: 'a', filter },
});

test('each section keeps its own pages', () => {
  const away = run(charts, { type: 'select', section: 'library' });
  expect(currentRoute(away)).toBeNull();

  const back = navigate(away, { type: 'select', section: 'home' });
  expect(currentRoute(back)).toEqual(chartsRoute);
});

test('back and forward walk the pages', () => {
  const back = run(charts, { type: 'back' });
  expect(currentRoute(back)).toBeNull();
  expect(canGoBack(back)).toBe(false);
  expect(canGoForward(back)).toBe(true);
  expect(currentRoute(navigate(back, { type: 'forward' }))).toEqual(chartsRoute);
});

test('choosing the current section returns to its first page', () => {
  const root = run(charts, { type: 'select', section: 'home' });
  expect(canGoBack(root)).toBe(false);
  expect(canGoForward(root)).toBe(false);
});

test('history is bounded', () => {
  const deep = run(...Array.from({ length: historyLimit + 5 }, () => charts));
  expect(deep.histories.home.pages).toHaveLength(historyLimit);
});

test('a search query is cleaned and bounded', () => {
  expect(searchQuery('  abc\u0000\n ')).toBe('abc');
  expect(searchQuery('   ')).toBeNull();
  expect(searchQuery('ї'.repeat(300))).toHaveLength(200);
});

test('a filter replaces the search instead of adding to the history', () => {
  const opened: NavigationAction = {
    type: 'open',
    route: { kind: 'search', query: 'a', filter: null },
  };
  const filtered = run(opened, search('songs'), search('albums'));
  expect(filtered.histories.home.pages).toHaveLength(1);
  expect(currentRoute(filtered)).toEqual({ kind: 'search', query: 'a', filter: 'albums' });
});

test('taking a filter off after "Show all" goes back', () => {
  const all: NavigationAction = {
    type: 'open',
    route: { kind: 'search', query: 'a', filter: null },
  };
  const more: NavigationAction = {
    type: 'open',
    route: { kind: 'search', query: 'a', filter: 'songs' },
  };
  const state = run(all, more, search(null));
  expect(state.histories.home.pages).toHaveLength(1);
});
