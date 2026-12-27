import { Bookmark, Pause, Play, Shuffle } from 'lucide-react';
import {
  Fragment,
  useSyncExternalStore,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import type {
  Bookmark as PageBookmark,
  Header as PageHeader,
  Item,
  PlayRequest,
} from '../bindings';
import { Artwork, Explicit } from '../catalog/Artwork';
import { useOpen } from '../catalog/open';
import { MoreButton } from '../menu/MoreButton';
import { usePlaylistPrompts } from '../playlists/context';
import { usePlayer, usePlayerStore } from '../player/context';
import { CopyLink } from './actions';
import { ExpandableText } from './ExpandableText';
import { t } from '../i18n';

/** What the buttons of a page play, and how to tell that it is playing. */
export interface PagePlayback {
  readonly play: PlayRequest | null;
  readonly shuffle: PlayRequest | null;
  /** The list the page plays. */
  readonly playlistId: string | null;
  /** The episodes of a show, which has no list of its own. */
  readonly episodes: readonly Item[];
}

interface Props {
  readonly header: PageHeader;
  readonly playback: PagePlayback;
  /** A show offers its latest episode and no shuffle. */
  readonly podcast?: boolean;
  readonly share: string | null;
  /** The page itself as an item, for the "⋯" menu; a show has none. */
  readonly menu?: Item;
  /** Present for one's own playlist, whose name and the rest can be changed. */
  readonly onEdit?: (() => void) | undefined;
  readonly onRateAll?: ((rating: 'like' | 'dislike') => void) | undefined;
  /** The filter of a track list. */
  readonly children?: ReactNode;
}

function Owners({ header }: { readonly header: PageHeader }): ReactElement | null {
  const open = useOpen();
  if (header.owners.length === 0) return null;
  return (
    <p className="entity-owners">
      {header.owners.map((owner, index) => {
        const page = owner.page ?? null;
        return (
          <Fragment key={`${String(index)}-${owner.name}`}>
            {index > 0 && ', '}
            {page === null ? (
              owner.name
            ) : (
              <button
                type="button"
                className="credit"
                onClick={() => {
                  open(page, owner.name);
                }}
              >
                {owner.name}
              </button>
            )}
          </Fragment>
        );
      })}
    </p>
  );
}

/** Keeps the page in the library, or gives it up. */
function KeepButton({
  bookmark,
  podcast,
}: {
  readonly bookmark: PageBookmark;
  readonly podcast: boolean;
}): ReactElement {
  const { keep, saves } = usePlaylistPrompts();
  const chosen = useSyncExternalStore(saves.subscribe, saves.snapshot);
  const saved = chosen.get(bookmark.playlistId) ?? bookmark.saved;
  return (
    <button
      type="button"
      className={saved ? 'pill prominent keep' : 'pill keep'}
      onClick={() => {
        keep(bookmark.playlistId, !saved, { podcast });
      }}
    >
      <Bookmark aria-hidden fill={saved ? 'currentColor' : 'none'} />
      {saved ? t('Видалити з бібліотеки') : t('Зберегти в бібліотеку')}
    </button>
  );
}

function Actions({
  header,
  playback,
  podcast,
  share,
  menu,
  onEdit,
  onRateAll,
  children,
}: {
  readonly header: PageHeader;
  readonly playback: PagePlayback;
  readonly podcast: boolean;
  readonly share: string | null;
  readonly menu: Item | undefined;
  readonly onEdit: (() => void) | undefined;
  readonly onRateAll: ((rating: 'like' | 'dislike') => void) | undefined;
  readonly children: ReactNode;
}): ReactElement {
  const store = usePlayerStore();
  const current = usePlayer((snapshot) => {
    const song = snapshot.view?.song ?? null;
    if (song === null) return false;
    return podcast
      ? playback.episodes.some(
          ({ target }) => target.kind === 'episode' && target.videoId === song.videoId,
        )
      : playback.playlistId !== null && song.playlistId === playback.playlistId;
  });
  const paused = usePlayer((snapshot) => snapshot.view?.paused !== false);
  const shuffled = usePlayer((snapshot) => snapshot.view?.shuffle === true);
  const owners = header.owners.map((owner) => owner.name).join(', ');
  const chosen = {
    title: header.title,
    subtitle: owners === '' ? null : owners,
    artwork: header.thumbnail ?? null,
  };
  const playing = current && !paused;
  const playLabel = playing ? t('Пауза') : podcast ? t('Слухати останній') : t('Відтворити');

  function start(request: PlayRequest | null): void {
    if (request !== null) store.start(request, chosen);
  }

  function onPlay(event: MouseEvent): void {
    const shuffles = !podcast && event.altKey;
    if (current && !shuffles) store.command({ kind: 'toggle' });
    else start(shuffles ? playback.shuffle : playback.play);
  }

  return (
    <div className="entity-actions">
      <button
        type="button"
        className="round-play"
        aria-label={playLabel}
        title={playing || podcast ? playLabel : t('Відтворити (Alt-клік — перемішати)')}
        disabled={playback.play === null}
        onClick={onPlay}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </button>
      {!podcast && (
        <button
          type="button"
          className="pill"
          aria-pressed={current && shuffled}
          disabled={playback.shuffle === null}
          onClick={() => {
            if (current) store.command({ kind: 'toggleShuffle' });
            else start(playback.shuffle);
          }}
        >
          <Shuffle aria-hidden />
          {t('Перемішати')}
        </button>
      )}
      {header.bookmark && <KeepButton bookmark={header.bookmark} podcast={podcast} />}
      {share !== null && <CopyLink url={share} />}
      {menu !== undefined && (
        <MoreButton
          subject={{
            item: menu,
            place: 'header',
            ...(onEdit && { edit: onEdit }),
            ...(onRateAll && { rateAll: onRateAll }),
          }}
        />
      )}
      {children}
    </div>
  );
}

/** The top of an album, a playlist or a show. */
export function Header({
  header,
  playback,
  podcast = false,
  share,
  menu,
  onEdit,
  onRateAll,
  children,
}: Props): ReactElement {
  const description = header.description ?? null;
  return (
    <header className="entity-header">
      <Artwork src={header.thumbnail ?? null} round={false} />
      <div className="entity-text">
        <span className="title-line">
          <h1 title={header.title}>{header.title}</h1>
          {header.explicit && <Explicit />}
        </span>
        <Owners header={header} />
        {[header.subtitle, header.details].map(
          (line, index) =>
            line !== null &&
            line !== undefined && (
              <p key={index} className="entity-line">
                {line}
              </p>
            ),
        )}
        {description !== null && <ExpandableText text={description} />}
        <Actions
          header={header}
          playback={playback}
          podcast={podcast}
          share={share}
          menu={menu}
          onEdit={onEdit}
          onRateAll={onRateAll}
        >
          {children}
        </Actions>
      </div>
    </header>
  );
}
