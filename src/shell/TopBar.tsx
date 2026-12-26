import {
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  LogOut,
  PanelLeft,
  Search,
} from 'lucide-react';
import { useState, type ReactElement, type RefObject } from 'react';

import { hasSession, type Account } from '../account';
import { searchQuery } from '../navigation';
import { sectionInfo, sections, type Section } from '../sections';

interface Props {
  readonly account: Account;
  readonly section: Section;
  readonly sidebarVisible: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly searchRef: RefObject<HTMLInputElement | null>;
  readonly onToggleSidebar: () => void;
  readonly onSelectSection: (section: Section) => void;
  readonly onBack: () => void;
  readonly onForward: () => void;
  readonly onSearch: (query: string) => void;
  readonly onSignIn: () => void;
  readonly onSignOut: () => void;
}

function GoMenu({
  section,
  onSelectSection,
}: Pick<Props, 'section' | 'onSelectSection'>): ReactElement {
  const Current = sectionInfo[section].icon;
  return (
    <>
      <button type="button" className="icon" aria-label="Перейти" popoverTarget="go-menu">
        <Current aria-hidden />
      </button>
      <div id="go-menu" className="menu menu-go" popover="auto">
        {sections.map((entry) => {
          const { title, icon: Icon } = sectionInfo[entry];
          return (
            <button
              key={entry}
              type="button"
              className="row"
              popoverTarget="go-menu"
              popoverTargetAction="hide"
              onClick={() => {
                onSelectSection(entry);
              }}
            >
              <Icon aria-hidden />
              {title}
            </button>
          );
        })}
      </div>
    </>
  );
}

function AccountButton({
  account,
  onSignIn,
  onSignOut,
}: Pick<Props, 'account' | 'onSignIn' | 'onSignOut'>): ReactElement {
  if (!hasSession(account)) {
    return (
      <button
        type="button"
        className="pill prominent"
        disabled={account.status !== 'signedOut'}
        onClick={onSignIn}
      >
        {account.status === 'signingIn' ? 'Вхід…' : 'Увійти'}
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        className="icon avatar"
        aria-label="Обліковий запис"
        popoverTarget="account-menu"
      >
        <CircleUserRound aria-hidden />
      </button>
      <div id="account-menu" className="menu menu-account" popover="auto">
        <button
          type="button"
          className="row"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          disabled={account.status === 'signingOut'}
          onClick={onSignOut}
        >
          <LogOut aria-hidden />
          Вийти з облікового запису
        </button>
      </div>
    </>
  );
}

export function TopBar({
  account,
  section,
  sidebarVisible,
  canGoBack,
  canGoForward,
  searchRef,
  onToggleSidebar,
  onSelectSection,
  onBack,
  onForward,
  onSearch,
  onSignIn,
  onSignOut,
}: Props): ReactElement {
  const [text, setText] = useState('');

  return (
    <header className="topbar">
      <div className="group">
        <button
          type="button"
          className="icon"
          aria-label="Показати або сховати бічну панель"
          aria-pressed={sidebarVisible}
          onClick={onToggleSidebar}
        >
          <PanelLeft aria-hidden />
        </button>
        {!sidebarVisible && <GoMenu section={section} onSelectSection={onSelectSection} />}
        <button
          type="button"
          className="icon"
          aria-label="Назад"
          disabled={!canGoBack}
          onClick={onBack}
        >
          <ChevronLeft aria-hidden />
        </button>
        <button
          type="button"
          className="icon"
          aria-label="Вперед"
          disabled={!canGoForward}
          onClick={onForward}
        >
          <ChevronRight aria-hidden />
        </button>
      </div>
      <form
        role="search"
        className="search"
        onSubmit={(event) => {
          event.preventDefault();
          const query = searchQuery(text);
          if (query !== null) onSearch(query);
        }}
      >
        <Search aria-hidden />
        <input
          ref={searchRef}
          type="search"
          aria-label="Пошук"
          placeholder="Шукайте пісні, альбоми, виконавців"
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </form>
      <div className="trailing">
        <AccountButton account={account} onSignIn={onSignIn} onSignOut={onSignOut} />
      </div>
    </header>
  );
}
