import { useReducer, useRef, type ReactElement } from 'react';

import { hasSession } from './account';
import { canGoBack, canGoForward, currentRoute, initialNavigation, navigate } from './navigation';
import { Page } from './shell/Page';
import { Sidebar } from './shell/Sidebar';
import { Toasts } from './shell/Toasts';
import { TopBar } from './shell/TopBar';
import { useShortcuts } from './shell/useShortcuts';
import { useSidebar } from './shell/useSidebar';
import type { Section } from './sections';
import { useAccount } from './useAccount';

export function App(): ReactElement {
  const { account, signIn, signOut, dismissNotice } = useAccount();
  const [navigation, dispatch] = useReducer(navigate, initialNavigation);
  const sidebar = useSidebar();
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  useShortcuts(dispatch, searchRef);

  const route = currentRoute(navigation);
  const signedIn = hasSession(account);
  const depth = navigation.histories[navigation.section].pages.length;

  function selectSection(section: Section): void {
    dispatch({ type: 'select', section });
    contentRef.current?.scrollTo(0, 0);
  }

  return (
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
          dispatch({ type: 'open', route: { kind: 'search', query } });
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
      {/* A new page starts at its top. */}
      <main key={`${navigation.section}-${String(depth)}`} ref={contentRef} className="content">
        <div className="column">
          <Page
            section={navigation.section}
            route={route}
            signedIn={signedIn}
            onOpen={(target) => {
              dispatch({ type: 'open', route: target });
            }}
            onSignIn={signIn}
          />
        </div>
      </main>
      <Toasts account={account} onDismiss={dismissNotice} />
    </div>
  );
}
