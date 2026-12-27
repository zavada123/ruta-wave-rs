import type { BrowseTarget, OpeningPage } from './bindings';
import { sections, type Section } from './sections';

/** A page opened on top of a section. */
export type Route =
  | { readonly kind: 'search'; readonly query: string; readonly filter: string | null }
  | { readonly kind: 'browse'; readonly target: BrowseTarget; readonly title: string }
  /** What was listened to, opened from the library. */
  | { readonly kind: 'history' };

interface History {
  readonly pages: readonly Route[];
  readonly ahead: readonly Route[];
}

export type PlayerTab = 'upNext' | 'lyrics' | 'related';

/** The page that slides up over the content, and the tab it shows. */
export interface PlayerPageState {
  readonly open: boolean;
  readonly tab: PlayerTab;
}

/** Each section remembers its own pages, as in the original. */
export interface Navigation {
  readonly section: Section;
  readonly histories: Readonly<Record<Section, History>>;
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
  /** Drops every page opened on a section: they were seen by an account that is gone. */
  | { readonly type: 'forget' };

export const historyLimit = 32;
const queryLimit = 200;

const empty: History = { pages: [], ahead: [] };

export const initialNavigation: Navigation = {
  section: 'home',
  histories: { home: empty, explore: empty, library: empty, podcasts: empty },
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
      state.histories[section].pages.filter((route) => route.kind !== 'history'),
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
  const histories = { ...initialNavigation.histories };
  for (const section of sections) {
    const list = isRecord(pages) ? pages[section] : null;
    if (!Array.isArray(list)) continue;
    const routes = list.map(storedRoute).filter((route) => route !== null);
    histories[section] = { pages: routes.slice(-historyLimit), ahead: [] };
  }
  const section = sections.find((each) => each === value['section']) ?? 'home';
  return { ...initialNavigation, section, histories };
}

export function currentRoute(state: Navigation): Route | null {
  return state.histories[state.section].pages.at(-1) ?? null;
}

export function canGoBack(state: Navigation): boolean {
  // Back closes the player page before it walks the pages under it.
  return state.playerPage.open || state.histories[state.section].pages.length > 0;
}

export function canGoForward(state: Navigation): boolean {
  return state.histories[state.section].ahead.length > 0;
}

/** The text to search for, or `null` when there is nothing to search for. */
export function searchQuery(text: string): string | null {
  const clean = Array.from(text.replace(/\p{Cc}/gu, '').trim())
    .slice(0, queryLimit)
    .join('');
  return clean === '' ? null : clean;
}

function withHistory(state: Navigation, history: History): Navigation {
  return { ...state, histories: { ...state.histories, [state.section]: history } };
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
    case 'forget':
      return { ...state, histories: initialNavigation.histories };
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
  const history = state.histories[state.section];
  switch (action.type) {
    case 'select':
      // Choosing the section already shown returns to its first page.
      return action.section === state.section
        ? withHistory(state, empty)
        : { ...state, section: action.section };
    case 'open':
      return withHistory(state, {
        pages: [...history.pages, action.route].slice(-historyLimit),
        ahead: [],
      });
    case 'replace': {
      const under = history.pages.slice(0, -1);
      // Going back to the variant one came from is just going back.
      if (JSON.stringify(under.at(-1)) === JSON.stringify(action.route)) {
        return withHistory(state, { pages: under, ahead: [] });
      }
      return withHistory(state, { pages: [...under, action.route], ahead: [] });
    }
    case 'back': {
      const left = history.pages.at(-1);
      if (left === undefined) return state;
      return withHistory(state, {
        pages: history.pages.slice(0, -1),
        ahead: [...history.ahead, left],
      });
    }
    case 'forward': {
      const next = history.ahead.at(-1);
      if (next === undefined) return state;
      return withHistory(state, {
        pages: [...history.pages, next],
        ahead: history.ahead.slice(0, -1),
      });
    }
  }
}
