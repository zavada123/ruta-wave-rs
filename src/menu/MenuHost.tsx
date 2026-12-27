import { useCallback, useState, type ReactElement, type ReactNode } from 'react';

import { useOpen } from '../catalog/open';
import type { Item, PlayRequest } from '../bindings';
import type { Keeping } from '../library/saves';
import { usePlayer, usePlayerStore } from '../player/context';
import { signInToRate } from '../player/rating';
import { chosenOf } from '../player/store';
import { usePlaylistPrompts } from '../playlists/context';
import { AccountPrompt } from '../shell/AccountPrompt';
import {
  actionsFor,
  actionTitles,
  artistsOf,
  changesQueue,
  type MenuAction,
  type MenuSubject,
} from './actions';
import { MenuContext, type MenuAnchor, type OpenMenu } from './context';
import { linkOf } from './links';
import { Popup, type Choice } from './Popup';
import { enqueueOf, playOf, radioOf, shuffleOf } from './requests';

const cannotPlay = 'Не вдалося відтворити';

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
  const openPage = useOpen();
  const playlists = usePlaylistPrompts();
  // The queue can be changed only when there is one, and not during an advertisement.
  const locked = usePlayer(
    (snapshot) => (snapshot.view?.song ?? null) === null || snapshot.view?.ad === true,
  );
  const { subject, at } = shown;
  const { item } = subject;
  const link = linkOf(item);
  const kept = subject.place === 'plain' ? acts.keepingOf(item) : null;

  function start(found: Promise<PlayRequest | null>): void {
    found.then(
      (request) => {
        if (request === null) store.notify(cannotPlay);
        else store.start(request, chosenOf(item));
      },
      () => {
        store.notify(cannotPlay);
      },
    );
  }

  function add(next: boolean): void {
    const failed = (): void => {
      store.notify('Не вдалося додати до черги');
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
      store.notify('Не вдалося поділитися');
    });
  }

  function perform(action: MenuAction): void {
    const { target, album } = item;
    switch (action) {
      case 'play':
        start(playOf(item));
        break;
      case 'shuffle':
        start(shuffleOf(item));
        break;
      case 'startRadio':
        start(radioOf(item));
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
      case 'saveToLibrary':
      case 'removeFromLibrary':
        if (kept !== null) {
          playlists.keep(kept.playlistId, action === 'saveToLibrary', { said: true });
        }
        break;
      case 'addToPlaylist':
        if ('videoId' in target) playlists.addTo([target.videoId], at);
        break;
      case 'removeFromQueue':
      case 'removeFromHistory':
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
      case 'copyLink':
        if (link !== null) store.copyLink(link);
        break;
      case 'share':
        if (link !== null) share(link);
        break;
      case 'openPlayer':
        acts.onOpenPlayer();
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

  const shareable = 'share' in navigator;
  const choices = actionsFor(subject, link, kept?.saved ?? null)
    .filter((action) => action !== 'share' || shareable)
    .map(choiceOf);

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

  return (
    <MenuContext value={open}>
      {children}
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
