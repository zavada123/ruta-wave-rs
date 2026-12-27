import { useEffect, useSyncExternalStore } from 'react';

import type { PageState, PageStore } from './pageStore';

const loading = { status: 'loading' } as const;

/** The page a request stands for, fetched when it is not there yet; `null` for no request. */
export function useOptionalPage<R, D>(
  store: PageStore<R, D>,
  request: R | null,
): PageState<D> | null {
  const page = useSyncExternalStore(store.subscribe, () =>
    request === null ? undefined : store.get(request),
  );
  const missing = page === undefined;
  useEffect(() => {
    if (request !== null && missing) store.load(request);
  }, [store, request, missing]);
  return request === null ? null : (page ?? loading);
}

/** The page a request stands for, fetched when it is not there yet. */
export function usePage<R, D>(store: PageStore<R, D>, request: R): PageState<D> {
  return useOptionalPage(store, request) ?? loading;
}
