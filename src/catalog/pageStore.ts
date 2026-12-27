import type { Failure } from '../bindings';

/** The answer to a request for a page, or for its next part. */
export type Fetched<D> =
  | { readonly kind: 'loaded'; readonly data: D; readonly next: string | null }
  | { readonly kind: 'failed'; readonly reason: Failure };

export interface Source<R, D> {
  readonly first: (request: R) => Promise<Fetched<D>>;
  /** The next part, joined to what is already there. */
  readonly more: (token: string, data: D) => Promise<Fetched<D>>;
}

export type PageState<D> =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly reason: Failure }
  | {
      readonly status: 'loaded';
      readonly data: D;
      readonly next: string | null;
      readonly more: 'idle' | 'loading' | 'failed';
    };

function unexpected<D>(): Fetched<D> {
  return { kind: 'failed', reason: 'unexpected' };
}

/**
 * The pages fetched so far, so that going back shows them at once.
 *
 * An answer is kept only while the entry that asked for it is still the current one, so what
 * was fetched before signing in or out never shows up afterwards.
 */
export class PageStore<R, D> {
  readonly #source: Source<R, D>;
  #pages = new Map<string, PageState<D>>();
  readonly #listeners = new Set<() => void>();

  constructor(source: Source<R, D>) {
    this.#source = source;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  get(request: R): PageState<D> | undefined {
    return this.#pages.get(JSON.stringify(request));
  }

  /** Fetches a page unless it is already here or on its way. */
  load(request: R): void {
    if (this.get(request) === undefined) this.reload(request);
  }

  reload(request: R): void {
    const key = JSON.stringify(request);
    const pending: PageState<D> = { status: 'loading' };
    this.#set(key, pending);
    void this.#source
      .first(request)
      .catch(unexpected<D>)
      .then((answer) => {
        if (this.#pages.get(key) !== pending) return;
        this.#set(
          key,
          answer.kind === 'loaded'
            ? { status: 'loaded', data: answer.data, next: answer.next, more: 'idle' }
            : { status: 'failed', reason: answer.reason },
        );
      });
  }

  /** Asks again for a page already asked for, keeping what is shown until the answer comes. */
  refresh(request: R): void {
    const key = JSON.stringify(request);
    const page = this.#pages.get(key);
    if (page === undefined) return;
    if (page.status !== 'loaded') {
      this.reload(request);
      return;
    }
    const pending: PageState<D> = { ...page, more: 'idle' };
    this.#set(key, pending);
    void this.#source
      .first(request)
      .catch(unexpected<D>)
      .then((answer) => {
        // On a failure what was there stays.
        if (this.#pages.get(key) !== pending || answer.kind !== 'loaded') return;
        this.#set(key, { status: 'loaded', data: answer.data, next: answer.next, more: 'idle' });
      });
  }

  loadMore(request: R): void {
    const key = JSON.stringify(request);
    const page = this.#pages.get(key);
    if (page?.status !== 'loaded' || page.next === null || page.more === 'loading') return;
    const { data, next } = page;
    const pending: PageState<D> = { status: 'loaded', data, next, more: 'loading' };
    this.#set(key, pending);
    void this.#source
      .more(next, data)
      .catch(unexpected<D>)
      .then((answer) => {
        if (this.#pages.get(key) !== pending) return;
        this.#set(
          key,
          answer.kind === 'loaded'
            ? {
                status: 'loaded',
                data: answer.data,
                // The same token again would fetch the same part for ever.
                next: answer.next === next ? null : answer.next,
                more: 'idle',
              }
            : { status: 'loaded', data, next, more: 'failed' },
        );
      });
  }

  /** Changes what is shown of a page without asking for it again. */
  update(request: R, change: (data: D) => D): void {
    const key = JSON.stringify(request);
    const page = this.#pages.get(key);
    if (page?.status !== 'loaded') return;
    // A part on its way was asked for with the old rows: it is asked for again.
    const more = page.more === 'loading' ? 'idle' : page.more;
    this.#set(key, { ...page, data: change(page.data), more });
  }

  /** Says that a page asked for before is no longer there. */
  lose(request: R): void {
    const key = JSON.stringify(request);
    if (this.#pages.has(key)) this.#set(key, { status: 'failed', reason: 'unavailable' });
  }

  clear(): void {
    this.#pages = new Map();
    this.#notify();
  }

  #set(key: string, page: PageState<D>): void {
    this.#pages.set(key, page);
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
