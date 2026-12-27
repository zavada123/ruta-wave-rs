import { Plus } from 'lucide-react';
import type { ReactElement } from 'react';

import { usePlaylistPrompts } from '../playlists/context';
import type { PlaylistEdits } from '../playlists/edits';
import type { SidebarStore } from '../playlists/useSidebarPlaylists';
import { sectionInfo, sections, type Section } from '../sections';
import { Playlists } from './Playlists';
import { t } from '../i18n';

interface Props {
  /** `null` while a page that belongs to no section, such as search, is shown. */
  readonly selected: Section | null;
  /** `false` until it is known whether someone is signed in. */
  readonly ready: boolean;
  readonly signedIn: boolean;
  readonly playlists: SidebarStore;
  readonly edits: PlaylistEdits;
  /** The playlist on screen. */
  readonly openedPlaylist: string | null;
  readonly onSelect: (section: Section) => void;
  readonly onSignIn: () => void;
}

export function Sidebar(props: Props): ReactElement {
  const { selected, ready, signedIn, onSelect, onSignIn } = props;
  const prompts = usePlaylistPrompts();
  return (
    <aside className="sidebar">
      <nav aria-label={t('Розділи')}>
        {sections.map((section) => {
          const { title, icon: Icon } = sectionInfo[section];
          return (
            <button
              key={section}
              type="button"
              className="row"
              aria-current={section === selected ? 'page' : undefined}
              onClick={() => {
                onSelect(section);
              }}
            >
              <Icon aria-hidden />
              {title}
            </button>
          );
        })}
      </nav>
      <h2>{t('Плейлисти')}</h2>
      <button
        type="button"
        className="row"
        title={t('Новий плейлист (Ctrl+N)')}
        popoverTarget={signedIn ? undefined : 'playlist-prompt'}
        onClick={
          signedIn
            ? () => {
                prompts.create([]);
              }
            : undefined
        }
      >
        <Plus aria-hidden />
        {t('Новий плейлист')}
      </button>
      {signedIn ? (
        <Playlists store={props.playlists} edits={props.edits} selected={props.openedPlaylist} />
      ) : !ready ? null : (
        <>
          <div className="card">
            <p>{t('Увійдіть, щоб створювати й зберігати плейлисти та бачити свою бібліотеку.')}</p>
            <button type="button" className="pill" onClick={onSignIn}>
              {t('Увійти')}
            </button>
          </div>
          <div id="playlist-prompt" className="menu menu-prompt" popover="auto">
            <p>{t('Увійдіть, щоб створювати плейлисти')}</p>
            <button
              type="button"
              className="pill prominent"
              popoverTarget="playlist-prompt"
              popoverTargetAction="hide"
              onClick={onSignIn}
            >
              {t('Увійти')}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
