import { useCallback, useEffect, useReducer, useRef, useState, type ReactElement } from 'react';

import { hasSession } from './account';
import type { BrowseTarget } from './bindings';
import { OpenContext } from './catalog/open';
import { PageStore } from './catalog/pageStore';
import { browseSource, searchSource } from './catalog/sources';
import { entitySource } from './entity/source';
import { canGoBack, canGoForward, currentRoute, initialNavigation, navigate } from './navigation';
import { PlayerContext } from './player/context';
import { PlayerBar } from './player/PlayerBar';
import { PlayerStore } from './player/store';
import { usePlayerShortcuts } from './player/usePlayerShortcuts';
import type { Section } from './sections';
import { Page } from './shell/Page';
import { Sidebar } from './shell/Sidebar';
import { Toasts } from './shell/Toasts';
import { TopBar } from './shell/TopBar';
import { useNativeFeel } from './shell/useNativeFeel';
import { useShortcuts } from './shell/useShortcuts';
import { useSidebar } from './shell/useSidebar';
import { useAccount } from './useAccount';
import { useScrollMemory } from './useScrollMemory';
import { useStored } from './useStored';

function isCountryCode(text: string): boolean {
  return /^[A-Z]{2}$/.test(text);
}

export function App(): ReactElement {
  const { account, signIn, signOut, dismissNotice } = useAccount();
  const [navigation, dispatch] = useReducer(navigate, initialNavigation);
  const sidebar = useSidebar();
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcuts(dispatch, searchRef);
  useNativeFeel();

  const [pages] = useState(() => new PageStore(browseSource));
  const [searches] = useState(() => new PageStore(searchSource));
  const [entities] = useState(() => new PageStore(entitySource));
  const [player] = useState(() => new PlayerStore());
  usePlayerShortcuts(player);
  useEffect(() => {
    player.connect();
  }, [player]);
  const [homeFilter, setHomeFilter] = useState<string | null>(null);
  const [country, setCountry] = useStored('chartsCountry', isCountryCode);

  const route = currentRoute(navigation);
  const signedIn = hasSession(account);
  const [contentRef, rememberScroll, scrollToTop] = useScrollMemory(
    JSON.stringify([navigation.section, route, homeFilter, country]),
  );

  // What a guest saw is not what the account sees, and the other way round.
  useEffect(() => {
    pages.clear();
    searches.clear();
    entities.clear();
  }, [signedIn, pages, searches, entities]);

  const open = useCallback((target: BrowseTarget, title: string) => {
    dispatch({ type: 'open', route: { kind: 'browse', target, title } });
  }, []);

  function selectSection(section: Section): void {
    if (section === navigation.section) scrollToTop();
    dispatch({ type: 'select', section });
  }

  return (
    <PlayerContext value={player}>
      <OpenContext value={open}>
        <div className="shell" data-sidebar={sidebar.visible}>
          <TopBar
            account={account}
            section={navigation.section}
            sidebarVisible={sidebar.visible}
            canGoBack={canGoBack(navigation)}
            canGoForward={canGoForward(navigation)}
            searchRef={searchRef}
            onToggleSidebar={sidebar.toggle}
            onSelectSection={selectSection}
            onBack={() => {
              dispatch({ type: 'back' });
            }}
            onForward={() => {
              dispatch({ type: 'forward' });
            }}
            onSearch={(query) => {
              dispatch({ type: 'open', route: { kind: 'search', query, filter: null } });
            }}
            onSignIn={signIn}
            onSignOut={signOut}
          />
          {sidebar.visible && (
            <Sidebar
              selected={route?.kind === 'search' ? null : navigation.section}
              signedIn={signedIn}
              onSelect={selectSection}
              onSignIn={signIn}
            />
          )}
          <main ref={contentRef} onScroll={rememberScroll} className="content">
            <div className="column">
              <Page
                section={navigation.section}
                route={route}
                ready={account.status !== 'checking'}
                signedIn={signedIn}
                pages={pages}
                searches={searches}
                entities={entities}
                onBack={() => {
                  dispatch({ type: 'back' });
                }}
                homeFilter={homeFilter}
                country={country}
                onChip={setHomeFilter}
                onCountry={setCountry}
                onFilter={(filter) => {
                  if (route?.kind !== 'search') return;
                  dispatch({ type: 'replace', route: { ...route, filter } });
                }}
                onSearch={(query, filter) => {
                  dispatch({ type: 'open', route: { kind: 'search', query, filter } });
                }}
                onSignIn={signIn}
              />
            </div>
          </main>
          <PlayerBar />
          <Toasts account={account} onDismiss={dismissNotice} />
        </div>
      </OpenContext>
    </PlayerContext>
  );
}
