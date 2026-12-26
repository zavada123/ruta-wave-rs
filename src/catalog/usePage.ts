import { useEffect, useSyncExternalStore } from 'react';

import type { PageState, PageStore } from './pageStore';

const loading = { status: 'loading' } as const;

/** The page a request stands for, fetched when it is not there yet. */
export function usePage<R, D>(store: PageStore<R, D>, request: R): PageState<D> {
  const page = useSyncExternalStore(store.subscribe, () => store.get(request));
  const missing = page === undefined;
  useEffect(() => {
    if (missing) store.load(request);
  }, [store, request, missing]);
  return page ?? loading;
}
