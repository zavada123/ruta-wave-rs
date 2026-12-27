import { createContext, useContext, useMemo } from 'react';

import type { Blocked, Credit, Item } from '../bindings';
import { t } from '../i18n';
import type { SettingsStore } from '../settings/store';
import type { Notices } from '../shell/notices';

/** What is never to be heard, and the ways to change that. */
export interface Blocklist {
  readonly list: readonly Blocked[];
  readonly add: (entry: Blocked) => void;
  readonly remove: (entry: Blocked) => void;
}

export const BlocklistContext = createContext<Blocklist>({
  list: [],
  add: () => undefined,
  remove: () => undefined,
});

export function useBlocklist(): Blocklist {
  return useContext(BlocklistContext);
}

const same = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase();

function sameEntry(one: Blocked, other: Blocked): boolean {
  if (one.kind === 'song') return other.kind === 'song' && one.videoId === other.videoId;
  if (other.kind !== 'artist') return false;
  const page = one.browseId ?? null;
  return (page !== null && page === (other.browseId ?? null)) || same(one.name, other.name);
}

/** The blocked entry that stands for this one, if there is one. */
export function findBlocked(list: readonly Blocked[], wanted: Blocked): Blocked | null {
  return list.find((entry) => sameEntry(entry, wanted)) ?? null;
}

/** A track as the list keeps it; `null` for what is no track. */
export function songEntry({ target, title, artists, subtitle }: Item): Blocked | null {
  if (target.kind !== 'song') return null;
  const by = artists.map((artist) => artist.name).join(', ') || (subtitle ?? '');
  const name = by === '' ? title : `${title} — ${by}`;
  return { kind: 'song', videoId: target.videoId, name };
}

export function artistEntry({ name, page }: Credit): Blocked {
  return { kind: 'artist', browseId: page.browseId, name };
}

/** Whether a track is one that is never played. */
export function isBlocked(list: readonly Blocked[], item: Item): boolean {
  if (list.length === 0) return false;
  const song = songEntry(item);
  return (
    (song !== null && findBlocked(list, song) !== null) ||
    (item.target.kind === 'song' &&
      item.artists.some((artist) => findBlocked(list, artistEntry(artist)) !== null))
  );
}

/** The list the settings keep, with a message that can take a change back. */
export function useBlocklistOf(
  settings: SettingsStore,
  notices: Notices,
  list: readonly Blocked[],
): Blocklist {
  return useMemo(() => {
    function without(entry: Blocked): Blocked[] {
      return settings.snapshot().blocked.filter((other) => !sameEntry(other, entry));
    }
    function keep(blocked: Blocked[]): void {
      void settings.change({ blocked }).then((kept) => {
        if (!kept) notices.show(t('Не вдалося зберегти налаштування'));
      });
    }
    function put(entry: Blocked): void {
      keep([...without(entry), entry]);
    }
    function drop(entry: Blocked): void {
      keep(without(entry));
    }
    function change(entry: Blocked, text: string, to: typeof put, back: typeof put): void {
      to(entry);
      notices.show(text, {
        undo: () => {
          back(entry);
        },
        redo: () => {
          to(entry);
        },
        commit: () => undefined,
      });
    }
    return {
      list,
      add: (entry) => {
        change(entry, t('Більше не гратиме: {name}', { name: entry.name }), put, drop);
      },
      remove: (entry) => {
        change(entry, t('Знову гратиме: {name}', { name: entry.name }), drop, put);
      },
    };
  }, [settings, notices, list]);
}
