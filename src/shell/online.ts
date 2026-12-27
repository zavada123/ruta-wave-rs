import { useEffect, useSyncExternalStore } from 'react';

function subscribe(changed: () => void): () => void {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine);
}

/**
 * Runs `action` each time the network comes back. Only what is on screen listens, so a retry is
 * for what can be seen.
 */
export function useOnReconnect(action: () => void): void {
  useEffect(() => {
    window.addEventListener('online', action);
    return () => {
      window.removeEventListener('online', action);
    };
  }, [action]);
}
