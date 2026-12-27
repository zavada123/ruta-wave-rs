import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

import type { PlaylistDraft } from '../bindings';
import type { Choices } from '../library/choices';
import { likedBrowseId } from '../library/liked';
import { useOpen } from '../catalog/open';
import { usePlayerStore } from '../player/context';
import type { MenuAnchor } from '../menu/context';
import { AccountPrompt } from '../shell/AccountPrompt';
import { ConfirmDialog } from '../shell/ConfirmDialog';
import { AddToPlaylist } from './AddToPlaylist';
import { PlaylistPromptsContext, type ListedPlaylist, type PlaylistPrompts } from './context';
import type { PlaylistEdits } from './edits';
import { PlaylistDialog, type Details } from './PlaylistDialog';
import type { Ownership } from './ownership';
import type { SidebarStore } from './useSidebarPlaylists';
import { t } from '../i18n';

type Asked =
  | { readonly kind: 'add'; readonly videoIds: readonly string[]; readonly at: MenuAnchor }
  | { readonly kind: 'create'; readonly videoIds: readonly string[] }
  | { readonly kind: 'edit'; readonly playlistId: string; readonly details: Details }
  | { readonly kind: 'confirm'; readonly list: ListedPlaylist; readonly deletes: boolean }
  | { readonly kind: 'prompt'; readonly reason: string };

/** Each one asked for is another: what an old one still reports does not reach the new. */
type Shown = Asked & { readonly number: number };

const newPlaylist: Details = { title: '', description: '', privacy: 'private' };

const signInToAdd = t('Увійдіть, щоб додавати пісні до плейлистів');
const signInToCreate = t('Увійдіть, щоб створювати плейлисти');
const signInToKeep = t('Увійдіть, щоб зберегти в бібліотеку');
const signInToKeepShows = t('Увійдіть, щоб зберігати подкасти');
const signInToFollow = t('Увійдіть, щоб підписатися');

/** Keeps the one dialog about playlists, which menus, the queue and the sidebar open. */
export function PlaylistHost({
  signedIn,
  onSignIn,
  store,
  edits,
  saves,
  follows,
  deletions,
  ownership,
  children,
}: {
  readonly signedIn: boolean;
  readonly onSignIn: () => void;
  readonly store: SidebarStore;
  readonly edits: PlaylistEdits;
  readonly saves: Choices;
  readonly follows: Choices;
  readonly deletions: Choices;
  readonly ownership: Ownership;
  readonly children: ReactNode;
}): ReactElement {
  const open = useOpen();
  const player = usePlayerStore();
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  // What was open was about the account that is gone.
  const [wasSignedIn, setWasSignedIn] = useState(signedIn);
  if (signedIn !== wasSignedIn) {
    setWasSignedIn(signedIn);
    setShown(null);
  }

  const show = useCallback((asked: Asked) => {
    setShown((current) => ({ ...asked, number: (current?.number ?? 0) + 1 }));
  }, []);
  const prompts = useMemo<PlaylistPrompts>(
    () => ({
      addTo(videoIds, at) {
        show(signedIn ? { kind: 'add', videoIds, at } : { kind: 'prompt', reason: signInToAdd });
      },
      removeList(list, from) {
        void ownership.resolve(list.browseId).then((owned) => {
          if (owned === null) player.notify(t('Не вдалося оновити бібліотеку'));
          else if (owned || from === 'key') show({ kind: 'confirm', list, deletes: owned });
          else saves.set(list.playlistId, false);
        });
      },
      deletions,
      ownership,
      editDetails(playlistId, details) {
        show({ kind: 'edit', playlistId, details });
      },
      removeTracks(playlistId, going, view) {
        edits.remove(playlistId, going, view);
      },
      append(playlistId, videoId, added) {
        edits.append(playlistId, videoId, added);
      },
      moveTracks(playlistId, reorder, apply) {
        edits.move(playlistId, reorder, apply);
      },
      dropSongs({ browseId, playlistId, title }, videoIds) {
        if (!signedIn) {
          show({ kind: 'prompt', reason: signInToAdd });
        } else if (browseId === likedBrowseId) {
          player.ratings.rateAll('like', () => Promise.resolve({ videoIds, complete: true }));
        } else {
          edits.add(videoIds, { playlistId, title });
        }
      },
      create(videoIds) {
        show(signedIn ? { kind: 'create', videoIds } : { kind: 'prompt', reason: signInToCreate });
      },
      keep(playlistId, saved, { said = false, podcast = false }) {
        if (signedIn) saves.set(playlistId, saved, said);
        else show({ kind: 'prompt', reason: podcast ? signInToKeepShows : signInToKeep });
      },
      saves,
      follow(channelId, followed) {
        if (signedIn) follows.set(channelId, followed);
        else show({ kind: 'prompt', reason: signInToFollow });
      },
      follows,
    }),
    [signedIn, edits, saves, follows, deletions, ownership, player, show],
  );
  const close = useCallback(() => {
    setShown(null);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.code !== 'KeyN') return;
      event.preventDefault();
      if (!event.repeat) prompts.create([]);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [prompts]);

  function save(playlistId: string, before: Details, after: Details): void {
    setBusy(true);
    void edits.update(playlistId, before, after).then((saved) => {
      setBusy(false);
      // On a failure the dialog stays, with what was written in it.
      if (saved) setShown((current) => (current?.kind === 'edit' ? null : current));
    });
  }

  function make(draft: PlaylistDraft): void {
    setBusy(true);
    void edits.create(draft).then((creation) => {
      setBusy(false);
      // On a plain failure the dialog stays, with what was written in it.
      if (creation.kind === 'failed') return;
      setShown((current) => (current?.kind === 'create' ? null : current));
      if (creation.kind !== 'created') return;
      const { playlistId, title } = creation.playlist;
      open({ browseId: `VL${playlistId}`, params: null }, title);
    });
  }

  return (
    <PlaylistPromptsContext value={prompts}>
      {children}
      {shown?.kind === 'add' && (
        <AddToPlaylist
          key={shown.number}
          store={store}
          edits={edits}
          at={shown.at}
          onPick={(playlist) => {
            edits.add(shown.videoIds, playlist);
            close();
          }}
          onNew={() => {
            prompts.create(shown.videoIds);
          }}
          onClose={close}
        />
      )}
      {shown?.kind === 'create' && (
        <PlaylistDialog
          key={shown.number}
          heading={t('Новий плейлист')}
          confirm={t('Створити')}
          initial={newPlaylist}
          busy={busy}
          onSubmit={({ title, description, privacy }) => {
            make({
              title,
              description,
              privacy: privacy ?? 'private',
              videoIds: [...shown.videoIds],
            });
          }}
          onClose={close}
        />
      )}
      {shown?.kind === 'edit' && (
        <PlaylistDialog
          key={shown.number}
          heading={t('Редагувати плейлист')}
          confirm={t('Зберегти')}
          initial={shown.details}
          busy={busy}
          onSubmit={(details) => {
            save(shown.playlistId, shown.details, details);
          }}
          onClose={close}
        />
      )}
      {shown?.kind === 'confirm' && (
        <ConfirmDialog
          key={shown.number}
          title={
            shown.deletes ? t('Видалити цей плейлист?') : t('Прибрати цей плейлист із бібліотеки?')
          }
          message={
            shown.deletes
              ? t('«{title}» буде видалено назавжди.', { title: shown.list.title })
              : t(
                  '«{title}» буде прибрано з вашої бібліотеки. Ви зможете зберегти його знову пізніше.',
                  { title: shown.list.title },
                )
          }
          confirm={shown.deletes ? t('Видалити') : t('Прибрати')}
          onConfirm={() => {
            (shown.deletes ? deletions : saves).set(shown.list.playlistId, shown.deletes);
            close();
          }}
          onClose={close}
        />
      )}
      {shown?.kind === 'prompt' && (
        <AccountPrompt
          key={shown.number}
          reason={shown.reason}
          onSignIn={onSignIn}
          onClose={close}
        />
      )}
    </PlaylistPromptsContext>
  );
}
