import type { BrowseTarget, OpeningPage } from './bindings';
import { sections, type Section } from './sections';

/** A page opened on top of a section. */
export type Route =
  | { readonly kind: 'search'; readonly query: string; readonly filter: string | null }
  | { readonly kind: 'browse'; readonly target: BrowseTarget; readonly title: string }
  /** What was listened to, opened from the library. */
  | { readonly kind: 'history' };

/** A place that was on screen: a section and the pages open on it. */
interface Location {
  readonly section: Section;
  readonly pages: readonly Route[];
}

export type PlayerTab = 'upNext' | 'lyrics' | 'related';

/** The page that slides up over the content, and the tab it shows. */
export interface PlayerPageState {
  readonly open: boolean;
  readonly tab: PlayerTab;
}

/**
 * As in the original: each section remembers its own pages, while back and forward walk the
 * places that were on screen, from one section to another.
 */
export interface Navigation {
  readonly section: Section;
  readonly paths: Readonly<Record<Section, readonly Route[]>>;
  /** The places left, the latest last. */
  readonly behind: readonly Location[];
  /** The places gone back from, the next one first. */
  readonly ahead: readonly Location[];
  readonly playerPage: PlayerPageState;
}

export type NavigationAction =
  | { readonly type: 'select'; readonly section: Section }
  | { readonly type: 'open'; readonly route: Route }
  /** Shows another variant of the page in place, as a search filter does. */
  | { readonly type: 'replace'; readonly route: Route }
  | { readonly type: 'back' }
  | { readonly type: 'forward' }
  /** Opens the player page on a tab, or closes it when it already shows that tab. */
  | { readonly type: 'togglePlayer'; readonly tab: PlayerTab | null }
  | { readonly type: 'playerTab'; readonly tab: PlayerTab }
  | { readonly type: 'closePlayer' }
  /** Drops every page that was opened: they were seen by an account that is gone. */
  | { readonly type: 'forget' };

export const historyLimit = 32;
const queryLimit = 200;

const noPages = { home: [], explore: [], library: [], podcasts: [] } as const;

export const initialNavigation: Navigation = {
  section: 'home',
  paths: noPages,
  behind: [],
  ahead: [],
  playerPage: { open: false, tab: 'upNext' },
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** A page read back from where it was stored, or `null` when it is not one. */
function storedRoute(value: unknown): Route | null {
  if (!isRecord(value)) return null;
  if (value['kind'] === 'search') {
    const { query, filter } = value;
    return typeof query === 'string' && (filter === null || typeof filter === 'string')
      ? { kind: 'search', query, filter }
      : null;
  }
  const { title, target } = value;
  if (value['kind'] !== 'browse' || typeof title !== 'string' || !isRecord(target)) return null;
  const { browseId, params = null } = target;
  return typeof browseId === 'string' && (params === null || typeof params === 'string')
    ? { kind: 'browse', title, target: { browseId, params } }
    : null;
}

/** What of the navigation comes back at the next launch. The history is left out. */
export function storable(state: Navigation): string {
  const pages = Object.fromEntries(
    sections.map((section) => [
      section,
      state.paths[section].filter((route) => route.kind !== 'history'),
    ]),
  );
  return JSON.stringify({ section: state.section, pages });
}

/** Where to start: at the chosen section, or where the app was left. */
export function startingNavigation(opening: OpeningPage, stored: string | null): Navigation {
  if (opening !== 'lastPage') return { ...initialNavigation, section: opening };
  let value: unknown;
  try {
    value = JSON.parse(stored ?? 'null');
  } catch {
    return initialNavigation;
  }
  if (!isRecord(value)) return initialNavigation;
  const { pages } = value;
  const section = sections.find((each) => each === value['section']) ?? 'home';
  // Only the section on screen comes back with its pages: a click on another one must not
  // land on a page of the launch before.
  const list = isRecord(pages) ? pages[section] : null;
  const routes = Array.isArray(list) ? list.map(storedRoute).filter((route) => route !== null) : [];
  return {
    ...initialNavigation,
    section,
    paths: { ...noPages, [section]: routes.slice(-historyLimit) },
  };
}

export function currentRoute(state: Navigation): Route | null {
  return state.paths[state.section].at(-1) ?? null;
}

export function canGoBack(state: Navigation): boolean {
  // Back closes the player page before it walks the pages under it.
  return state.playerPage.open || state.behind.length > 0 || state.paths[state.section].length > 0;
}

export function canGoForward(state: Navigation): boolean {
  return state.ahead.length > 0;
}

/** The text to search for, or `null` when there is nothing to search for. */
export function searchQuery(text: string): string | null {
  const clean = Array.from(text.replace(/\p{Cc}/gu, '').trim())
    .slice(0, queryLimit)
    .join('');
  return clean === '' ? null : clean;
}

function here(state: Navigation): Location {
  return { section: state.section, pages: state.paths[state.section] };
}

/** Whether two places, or two pages, are the same. */
function same(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

function withPages(state: Navigation, pages: readonly Route[]): Navigation {
  return { ...state, paths: { ...state.paths, [state.section]: pages } };
}

function show(state: Navigation, place: Location): Navigation {
  return withPages({ ...state, section: place.section }, place.pages);
}

/** Remembers the place being left for a new one. */
function record(state: Navigation): Navigation {
  const left = here(state);
  const behind = same(state.behind.at(-1), left)
    ? state.behind
    : [...state.behind, left].slice(-historyLimit);
  return { ...state, behind, ahead: [] };
}

/** The latest visit to `place` with nothing but its own section since, or -1. */
function earlierVisit(behind: readonly Location[], place: Location): number {
  for (let index = behind.length - 1; index >= 0; index -= 1) {
    if (behind[index]?.section !== place.section) return -1;
    if (same(behind[index], place)) return index;
  }
  return -1;
}

/** Takes pages off the section on screen, down to those given. */
function popTo(state: Navigation, pages: readonly Route[], asBack: boolean): Navigation {
  const place = { section: state.section, pages };
  const visit = earlierVisit(state.behind, place);
  if (visit >= 0) {
    const passed = state.behind.slice(visit + 1);
    return withPages(
      {
        ...state,
        behind: state.behind.slice(0, visit),
        ahead: [...passed, here(state), ...state.ahead],
      },
      pages,
    );
  }
  const left = asBack ? { ...state, ahead: [here(state), ...state.ahead] } : record(state);
  return withPages(left, pages);
}

function closed(state: Navigation): Navigation {
  return state.playerPage.open
    ? { ...state, playerPage: { ...state.playerPage, open: false } }
    : state;
}

export function navigate(state: Navigation, action: NavigationAction): Navigation {
  switch (action.type) {
    case 'togglePlayer': {
      const { open, tab } = state.playerPage;
      const wanted = action.tab ?? tab;
      const stays = !open || (action.tab !== null && action.tab !== tab);
      return { ...state, playerPage: { open: stays, tab: wanted } };
    }
    case 'playerTab':
      return { ...state, playerPage: { ...state.playerPage, tab: action.tab } };
    case 'closePlayer':
      return closed(state);
    case 'forget': {
      // What only an account has is not stayed on either.
      const guest = state.section === 'library' || state.section === 'podcasts';
      return {
        ...state,
        section: guest ? 'home' : state.section,
        paths: noPages,
        behind: [],
        ahead: [],
      };
    }
    case 'back':
      return state.playerPage.open ? closed(state) : walk(state, action);
    case 'select':
    case 'open':
    case 'replace':
    case 'forward':
      // Going anywhere else shows where one went.
      return walk(closed(state), action);
  }
}

type Walk = Extract<NavigationAction, { type: 'select' | 'open' | 'replace' | 'back' | 'forward' }>;

function walk(state: Navigation, action: Walk): Navigation {
  const pages = state.paths[state.section];
  switch (action.type) {
    case 'select':
      if (action.section !== state.section) {
        return { ...record(state), section: action.section };
      }
      // Choosing the section already shown returns to its first page.
      return pages.length === 0 ? state : popTo(state, [], false);
    case 'open':
      return withPages(record(state), [...pages, action.route].slice(-historyLimit));
    case 'replace': {
      const under = pages.slice(0, -1);
      // Going back to the variant one came from is just going back.
      if (same(under.at(-1), action.route)) return popTo(state, under, true);
      return withPages({ ...state, ahead: [] }, [...under, action.route]);
    }
    case 'back': {
      let place = state.behind.at(-1);
      // Pages brought back at launch have nothing behind them but the ones under them.
      if (place === undefined) {
        if (pages.length === 0) return state;
        place = { section: state.section, pages: pages.slice(0, -1) };
      }
      return show(
        { ...state, behind: state.behind.slice(0, -1), ahead: [here(state), ...state.ahead] },
        place,
      );
    }
    case 'forward': {
      const [next, ...ahead] = state.ahead;
      if (next === undefined) return state;
      return show({ ...state, behind: [...state.behind, here(state)], ahead }, next);
    }
  }
}
