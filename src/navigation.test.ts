import { expect, test } from 'vitest';

import {
  canGoBack,
  canGoForward,
  currentRoute,
  historyLimit,
  initialNavigation,
  navigate,
  searchQuery,
  startingNavigation,
  storable,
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

test('choosing the current section returns to its first page, and back returns', () => {
  const root = run(charts, { type: 'select', section: 'home' });
  expect(currentRoute(root)).toBeNull();
  // The visit before it left was the first page itself: there is nothing behind.
  expect(canGoBack(root)).toBe(false);
  expect(currentRoute(navigate(root, { type: 'forward' }))).toEqual(chartsRoute);
});

function to(section: 'home' | 'explore' | 'library' | 'podcasts'): NavigationAction {
  return { type: 'select', section };
}

test('back and forward cross the sections', () => {
  let state = run(to('library'), to('explore'), to('podcasts'));
  state = navigate(state, { type: 'back' });
  expect(state.section).toBe('explore');
  state = navigate(state, { type: 'back' });
  expect(state.section).toBe('library');
  state = navigate(navigate(state, { type: 'forward' }), { type: 'forward' });
  expect(state.section).toBe('podcasts');
  expect(canGoForward(state)).toBe(false);
});

test('back returns to the place visited, not down the pages a section remembers', () => {
  let state = run(charts, to('explore'), to('home'));
  state = navigate(state, { type: 'back' });
  expect(state.section).toBe('explore');
  state = navigate(state, { type: 'back' });
  expect(state.section).toBe('home');
  expect(currentRoute(state)).toEqual(chartsRoute);
});

test('history is bounded', () => {
  const deep = run(...Array.from({ length: historyLimit + 5 }, () => charts));
  expect(deep.paths.home).toHaveLength(historyLimit);
  expect(deep.behind).toHaveLength(historyLimit);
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
  expect(filtered.paths.home).toHaveLength(1);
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
  expect(state.paths.home).toHaveLength(1);
  expect(canGoForward(state)).toBe(true);
});

test('the player page opens on a tab and the same button closes it', () => {
  const lyrics: NavigationAction = { type: 'togglePlayer', tab: 'lyrics' };
  expect(run(lyrics).playerPage).toEqual({ open: true, tab: 'lyrics' });
  expect(run(lyrics, lyrics).playerPage.open).toBe(false);
  expect(run(lyrics, { type: 'togglePlayer', tab: 'upNext' }).playerPage).toEqual({
    open: true,
    tab: 'upNext',
  });
  // Without a tab it opens as it was left.
  const any: NavigationAction = { type: 'togglePlayer', tab: null };
  expect(run(lyrics, any, any).playerPage).toEqual({ open: true, tab: 'lyrics' });
});

test('back closes the player page before it leaves the page under it', () => {
  const over = run(charts, { type: 'togglePlayer', tab: null });
  expect(canGoBack(over)).toBe(true);
  const back = navigate(over, { type: 'back' });
  expect(back.playerPage.open).toBe(false);
  expect(currentRoute(back)).toEqual(chartsRoute);
  expect(run({ type: 'togglePlayer', tab: null }, charts).playerPage.open).toBe(false);
});

test('the section and its pages come back, the history does not', () => {
  const left = run({ type: 'select', section: 'library' }, charts, {
    type: 'open',
    route: { kind: 'history' },
  });
  const back = startingNavigation('lastPage', storable(left));
  expect(back.section).toBe('library');
  expect(back.paths.library).toEqual([
    { ...chartsRoute, target: { browseId: 'FEmusic_charts', params: null } },
  ]);
  // A chosen section starts at its first page.
  expect(startingNavigation('explore', storable(left))).toEqual({
    ...initialNavigation,
    section: 'explore',
  });
});

test('only the section on screen comes back with its pages', () => {
  const left = run(charts, to('explore'));
  const back = startingNavigation('lastPage', storable(left));
  expect(back.section).toBe('explore');
  expect(back.paths.home).toEqual([]);
  expect(canGoBack(back)).toBe(false);
});

test('pages brought back at launch are walked down', () => {
  const back = startingNavigation('lastPage', storable(run(charts)));
  expect(canGoBack(back)).toBe(true);
  const under = navigate(back, { type: 'back' });
  expect(currentRoute(under)).toBeNull();
  expect(currentRoute(navigate(under, { type: 'forward' }))).toMatchObject({ title: 'Чарти' });
});

test('what was stored is believed only when it makes sense', () => {
  for (const stored of [null, 'no', '1', '{"section":"elsewhere","pages":{"home":[{}]}}']) {
    expect(startingNavigation('lastPage', stored)).toEqual(initialNavigation);
  }
});

test('forgetting drops the opened pages and keeps a section a guest has', () => {
  const state = run(to('explore'), charts, { type: 'forget' });
  expect(state.section).toBe('explore');
  expect(currentRoute(state)).toBeNull();
  expect(canGoBack(state)).toBe(false);
  expect(run(to('library'), { type: 'forget' }).section).toBe('home');
});
