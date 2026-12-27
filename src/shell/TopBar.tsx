import {
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  History,
  LogOut,
  PanelLeft,
  Settings,
} from 'lucide-react';
import type { ReactElement, RefObject } from 'react';

import { hasSession, type Account } from '../account';
import { sectionInfo, sections, type Section } from '../sections';
import { SearchBox, type SearchHandle } from './SearchBox';

interface Props {
  readonly account: Account;
  readonly section: Section;
  readonly sidebarVisible: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly searchRef: RefObject<SearchHandle | null>;
  /** What the shown page searched for, and which page that is. */
  readonly shownQuery: string;
  readonly place: string;
  readonly onToggleSidebar: () => void;
  readonly onSelectSection: (section: Section) => void;
  readonly onBack: () => void;
  readonly onForward: () => void;
  readonly onSearch: (query: string) => void;
  readonly onSignIn: () => void;
  readonly onSignOut: () => void;
  readonly onHistory: () => void;
  readonly onSettings: () => void;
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
  onHistory,
  onSettings,
}: Pick<Props, 'account' | 'onSignIn' | 'onSignOut' | 'onHistory' | 'onSettings'>): ReactElement {
  if (!hasSession(account)) {
    return (
      <>
        <button
          type="button"
          className="icon"
          aria-label="Налаштування"
          title="Налаштування (Ctrl+,)"
          onClick={onSettings}
        >
          <Settings aria-hidden />
        </button>
        <button
          type="button"
          className="pill prominent"
          disabled={account.status !== 'signedOut'}
          onClick={onSignIn}
        >
          {account.status === 'signingIn' ? 'Вхід…' : 'Увійти'}
        </button>
      </>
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
          onClick={onHistory}
        >
          <History aria-hidden />
          Історія
        </button>
        <button
          type="button"
          className="row"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onSettings}
        >
          <Settings aria-hidden />
          Налаштування…
        </button>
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
  shownQuery,
  place,
  onToggleSidebar,
  onSelectSection,
  onBack,
  onForward,
  onSearch,
  onSignIn,
  onSignOut,
  onHistory,
  onSettings,
}: Props): ReactElement {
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
      <SearchBox
        ref={searchRef}
        shownQuery={shownQuery}
        place={place}
        signedIn={hasSession(account)}
        onSearch={onSearch}
      />
      <div className="trailing">
        <AccountButton
          account={account}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          onHistory={onHistory}
          onSettings={onSettings}
        />
      </div>
    </header>
  );
}
