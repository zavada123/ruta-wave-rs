import type { Section } from './sections';

/** A page opened on top of a section. */
export type Route =
  | { readonly kind: 'search'; readonly query: string }
  | { readonly kind: 'newReleases' }
  | { readonly kind: 'charts' }
  | { readonly kind: 'moods' };

interface History {
  readonly pages: readonly Route[];
  readonly ahead: readonly Route[];
}

/** Each section remembers its own pages, as in the original. */
export interface Navigation {
  readonly section: Section;
  readonly histories: Readonly<Record<Section, History>>;
}

export type NavigationAction =
  | { readonly type: 'select'; readonly section: Section }
  | { readonly type: 'open'; readonly route: Route }
  | { readonly type: 'back' }
  | { readonly type: 'forward' };

export const historyLimit = 32;
const queryLimit = 200;

const empty: History = { pages: [], ahead: [] };

export const initialNavigation: Navigation = {
  section: 'home',
  histories: { home: empty, explore: empty, library: empty, podcasts: empty },
};

export function currentRoute(state: Navigation): Route | null {
  return state.histories[state.section].pages.at(-1) ?? null;
}

export function canGoBack(state: Navigation): boolean {
  return state.histories[state.section].pages.length > 0;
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

export function navigate(state: Navigation, action: NavigationAction): Navigation {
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
