import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  useMemo,
} from 'react';

import { artistEntry, findBlocked, songEntry, useBlocklist } from '../blocked/blocklist';
import { pageOf } from '../catalog/items';
import { useOpen } from '../catalog/open';
import type { Blocked, Item } from '../bindings';
import type { Keeping } from '../library/saves';
import { usePlayer, usePlayerStore } from '../player/context';
import { signInToRate } from '../player/rating';
import { useStartFound } from '../player/useStartFound';
import { usePlaylistPrompts, type ListedPlaylist } from '../playlists/context';
import { removable } from '../playlists/ownership';
import { AccountPrompt } from '../shell/AccountPrompt';
import {
  actionsFor,
  actionTitles,
  artistsOf,
  changesQueue,
  type MenuAction,
  type MenuSubject,
} from './actions';
import { AccountGateContext, MenuContext, type MenuAnchor, type OpenMenu } from './context';
import { linkOf } from './links';
import { Popup, type Choice } from './Popup';
import { enqueueOf, playOf, radioOf, shuffleOf } from './requests';
import { t } from '../i18n';

/** A list of the side as it can be let go, or `null` for one that cannot. */
function sidebarList(item: Item): ListedPlaylist | null {
  const browseId = pageOf(item)?.browseId;
  if (browseId === undefined || !removable(browseId)) return null;
  return { browseId, playlistId: browseId.replace(/^VL/, ''), title: item.title };
}

interface Shown {
  readonly subject: MenuSubject;
  readonly at: MenuAnchor;
  readonly number: number;
}

interface Acts {
  readonly signedIn: boolean;
  /** What the library keeps a card as. */
  readonly keepingOf: (item: Item) => Keeping | null;
  readonly onOpenPlayer: () => void;
  /** Says that an action needs an account. */
  readonly onNeedAccount: (reason: string) => void;
}

/** What of this thing can be kept from ever playing: the track, and who made it. */
function blockable({ item, place }: MenuSubject): Blocked[] {
  if (place === 'heldStart' || place === 'header') return [];
  if (item.target.kind === 'artist') {
    const { browseId } = item.target.page;
    return [{ kind: 'artist', browseId, name: item.title }];
  }
  const song = songEntry(item);
  return song === null ? [] : [song, ...artistsOf(item).map(artistEntry)];
}

function ItemMenu({
  shown,
  acts,
  onClose,
}: {
  readonly shown: Shown;
  readonly acts: Acts;
  readonly onClose: () => void;
}): ReactElement {
  const store = usePlayerStore();
  const start = useStartFound();
  const openPage = useOpen();
  const playlists = usePlaylistPrompts();
  const blocklist = useBlocklist();
  // The queue can be changed only when there is one, and not during an advertisement.
  const locked = usePlayer(
    (snapshot) => (snapshot.view?.song ?? null) === null || snapshot.view?.ad === true,
  );
  const { subject, at } = shown;
  const { item } = subject;
  const link = linkOf(item);
  const kept = subject.place === 'plain' ? acts.keepingOf(item) : null;
  const list = subject.place === 'sidebarPlaylist' ? sidebarList(item) : null;
  const { ownership } = playlists;
  useSyncExternalStore(ownership.subscribe, ownership.snapshot);
  const owned = list === null ? null : ownership.of(list.browseId);
  const removal = list === null ? null : owned === null ? 'either' : owned ? 'delete' : 'remove';
  // Asked for as the menu opens, so that it soon says what it will do.
  const browseId = list?.browseId;
  useEffect(() => {
    if (browseId !== undefined) void ownership.resolve(browseId);
  }, [ownership, browseId]);

  function add(next: boolean): void {
    const failed = (): void => {
      store.notify(t('Не вдалося додати до черги'));
    };
    enqueueOf(item).then((request) => {
      if (request === null) failed();
      else store.enqueue(request, next);
    }, failed);
  }

  function share(url: string): void {
    navigator.share({ title: item.title, url }).catch((error: unknown) => {
      // Closing the system's window without choosing is not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      store.notify(t('Не вдалося поділитися'));
    });
  }

  function perform(action: MenuAction): void {
    const { target, album } = item;
    switch (action) {
      case 'play':
        start(item, playOf(item));
        break;
      case 'shuffle':
        start(item, shuffleOf(item));
        break;
      case 'startRadio':
        start(item, radioOf(item));
        break;
      case 'open':
        if ('page' in target) openPage(target.page, item.title);
        break;
      case 'playNext':
        if (subject.playNext === undefined) add(true);
        else subject.playNext();
        break;
      case 'addToQueue':
        add(false);
        break;
      case 'editPlaylist':
        subject.edit?.();
        break;
      case 'deletePlaylist':
      case 'removeOrDelete':
        if (list !== null) playlists.removeList(list, 'menu');
        break;
      case 'saveToLibrary':
      case 'removeFromLibrary':
        if (list !== null) playlists.removeList(list, 'menu');
        else if (kept !== null) {
          playlists.keep(kept.playlistId, action === 'saveToLibrary', { said: true });
        }
        break;
      case 'addToPlaylist':
        if ('videoId' in target) playlists.addTo([target.videoId], at);
        break;
      case 'removeFromQueue':
      case 'removeFromHistory':
      case 'removeFromPlaylist':
        subject.remove?.();
        break;
      case 'goToAlbum':
        if (album !== null && album !== undefined) openPage(album.page, album.name);
        break;
      case 'goToArtist': {
        const artist = artistsOf(item)[0];
        if (artist !== undefined) openPage(artist.page, artist.name);
        break;
      }
      case 'like':
        if (!acts.signedIn) acts.onNeedAccount(signInToRate('like'));
        else if ('videoId' in target) store.ratings.rate(target.videoId, 'like');
        break;
      case 'likeAll':
      case 'dislikeAll': {
        const rating = action === 'likeAll' ? 'like' : 'dislike';
        if (!acts.signedIn) acts.onNeedAccount(signInToRate(rating));
        else subject.rateAll?.(rating);
        break;
      }
      case 'copyLink':
        if (link !== null) store.copyLink(link);
        break;
      case 'share':
        if (link !== null) share(link);
        break;
      case 'openPlayer':
        acts.onOpenPlayer();
        break;
      case 'dontResume':
        subject.dontResume?.();
        break;
      case 'repeatOff':
      case 'repeatAll':
      case 'repeatOne':
        store.command({ kind: 'cycleRepeat' });
        break;
      case 'shuffleOff':
      case 'shuffleOn':
        store.command({ kind: 'toggleShuffle' });
        break;
    }
  }

  function choiceOf(action: MenuAction): Choice {
    const base = {
      key: action,
      label: actionTitles[action],
      disabled: locked && changesQueue(action),
    };
    const artists = action === 'goToArtist' ? artistsOf(item) : [];
    if (artists.length > 1) {
      return {
        ...base,
        choices: artists.map((artist) => ({
          key: artist.page.browseId,
          label: artist.name,
          run: () => {
            openPage(artist.page, artist.name);
          },
        })),
      };
    }
    return {
      ...base,
      run: () => {
        perform(action);
      },
    };
  }

  function blockChoice(entry: Blocked): Choice {
    const held = findBlocked(blocklist.list, entry);
    const { name } = entry;
    const label =
      entry.kind === 'song'
        ? held === null
          ? t('Не грати цю пісню')
          : t('Дозволити цю пісню знову')
        : held === null
          ? t('Не грати виконавця «{name}»', { name })
          : t('Дозволити виконавця «{name}» знову', { name });
    return {
      key: `block-${entry.kind}-${name}`,
      label,
      run: () => {
        if (held === null) blocklist.add(entry);
        else blocklist.remove(held);
      },
    };
  }

  const shareable = 'share' in navigator;
  const choices = [
    ...actionsFor(subject, link, kept?.saved ?? null, removal)
      .filter((action) => action !== 'share' || shareable)
      .map(choiceOf),
    ...blockable(subject).map(blockChoice),
  ];

  return <Popup label={item.title} choices={choices} at={at} onClose={onClose} />;
}

/** Keeps the one menu of the app, which rows, cards and the bar open. */
export function MenuHost({
  signedIn,
  keepingOf,
  onSignIn,
  onOpenPlayer,
  children,
}: {
  readonly signedIn: boolean;
  readonly keepingOf: (item: Item) => Keeping | null;
  readonly onSignIn: () => void;
  readonly onOpenPlayer: () => void;
  readonly children: ReactNode;
}): ReactElement {
  const [shown, setShown] = useState<Shown | null>(null);
  const [needed, setNeeded] = useState<string | null>(null);

  const open = useCallback<OpenMenu>((subject, at) => {
    setShown((current) =>
      // A second click of the button that opened it closes it.
      at.opener !== null && current?.at.opener === at.opener
        ? null
        : { subject, at, number: (current?.number ?? 0) + 1 },
    );
  }, []);
  const close = useCallback(() => {
    setShown(null);
  }, []);
  const closePrompt = useCallback(() => {
    setNeeded(null);
  }, []);
  const gate = useMemo(() => ({ signedIn, ask: setNeeded }), [signedIn]);

  return (
    <MenuContext value={open}>
      <AccountGateContext value={gate}>{children}</AccountGateContext>
      {shown !== null && (
        <ItemMenu
          key={shown.number}
          shown={shown}
          acts={{ signedIn, keepingOf, onOpenPlayer, onNeedAccount: setNeeded }}
          onClose={close}
        />
      )}
      {needed !== null && (
        <AccountPrompt reason={needed} onSignIn={onSignIn} onClose={closePrompt} />
      )}
    </MenuContext>
  );
}
