import type { Item, PlayRequest } from '../bindings';
import { usePlayerStore } from './context';
import { chosenOf } from './store';
import { t } from '../i18n';

const cannotPlay = t('Не вдалося відтворити');

/** Starts what has to be looked up first for an item, such as an artist's radio. */
export function useStartFound(): (item: Item, found: Promise<PlayRequest | null>) => void {
  const store = usePlayerStore();
  return (item, found) => {
    found.then(
      (request) => {
        if (request === null) store.notify(cannotPlay);
        else store.start(request, chosenOf(item));
      },
      () => {
        store.notify(cannotPlay);
      },
    );
  };
}
