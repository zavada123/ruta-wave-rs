import { Plus } from 'lucide-react';
import type { ReactElement } from 'react';

import { sectionInfo, sections, type Section } from '../sections';

interface Props {
  /** `null` while a page that belongs to no section, such as search, is shown. */
  readonly selected: Section | null;
  readonly signedIn: boolean;
  readonly onSelect: (section: Section) => void;
  readonly onSignIn: () => void;
}

export function Sidebar({ selected, signedIn, onSelect, onSignIn }: Props): ReactElement {
  return (
    <aside className="sidebar">
      <nav aria-label="Розділи">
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
      <h2>Плейлисти</h2>
      <button
        type="button"
        className="row"
        popoverTarget={signedIn ? undefined : 'playlist-prompt'}
        disabled={signedIn}
      >
        <Plus aria-hidden />
        Новий плейлист
      </button>
      {signedIn ? (
        <p className="card">Список плейлистів ще в роботі.</p>
      ) : (
        <>
          <div className="card">
            <p>Увійдіть, щоб створювати й зберігати плейлисти та бачити свою бібліотеку.</p>
            <button type="button" className="pill" onClick={onSignIn}>
              Увійти
            </button>
          </div>
          <div id="playlist-prompt" className="menu menu-prompt" popover="auto">
            <p>Увійдіть, щоб створювати плейлисти</p>
            <button
              type="button"
              className="pill prominent"
              popoverTarget="playlist-prompt"
              popoverTargetAction="hide"
              onClick={onSignIn}
            >
              Увійти
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
