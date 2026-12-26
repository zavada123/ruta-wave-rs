import { commands, type BrowseTarget, type Page, type SearchPage } from '../bindings';
import type { Fetched, Source } from './pageStore';

export interface BrowseRequest {
  readonly target: BrowseTarget;
  /** Whose charts to show. */
  readonly country: string | null;
}

export interface SearchRequest {
  readonly query: string;
  readonly filter: string | null;
}

/** What `more` adds that is not there yet. */
export function unseen<T>(have: readonly T[], more: readonly T[]): T[] {
  const seen = new Set(have.map((entry) => JSON.stringify(entry)));
  return more.filter((entry) => !seen.has(JSON.stringify(entry)));
}

export const browseSource: Source<BrowseRequest, Page> = {
  async first({ target, country }) {
    const reply = await commands.browse(target, country);
    if (reply.kind === 'failed') return reply;
    return { kind: 'loaded', data: reply.page, next: reply.page.continuation ?? null };
  },
  async more(token, data) {
    const reply = await commands.browseMore(token);
    if (reply.kind === 'failed') return reply;
    const shelves = unseen(data.shelves, reply.page.shelves);
    return {
      kind: 'loaded',
      data: { ...data, shelves: [...data.shelves, ...shelves] },
      next: shelves.length === 0 ? null : (reply.page.continuation ?? null),
    };
  },
};

function continuationOf(page: SearchPage): string | null {
  return page.results.kind === 'filtered' ? (page.results.continuation ?? null) : null;
}

export const searchSource: Source<SearchRequest, SearchPage> = {
  async first({ query, filter }) {
    const reply = await commands.search(query, filter);
    if (reply.kind === 'failed') return reply;
    return { kind: 'loaded', data: reply.page, next: continuationOf(reply.page) };
  },
  async more(token, data): Promise<Fetched<SearchPage>> {
    const reply = await commands.searchMore(token);
    if (reply.kind === 'failed') return reply;
    if (data.results.kind !== 'filtered' || reply.page.results.kind !== 'filtered') {
      return { kind: 'failed', reason: 'unexpected' };
    }
    const items = unseen(data.results.items, reply.page.results.items);
    return {
      kind: 'loaded',
      data: { ...data, results: { ...data.results, items: [...data.results.items, ...items] } },
      next: items.length === 0 ? null : continuationOf(reply.page),
    };
  },
};
