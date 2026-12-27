import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';

import { hasSession } from './account';
import { commands, type BrowseTarget, type Item, type MusicLink } from './bindings';
import { entityKindOf } from './catalog/items';
import { OpenContext } from './catalog/open';
import { PageStore } from './catalog/pageStore';
import { browseSource, searchSource } from './catalog/sources';
import { entitySource } from './entity/source';
import { HistoryStore } from './library/history';
import { likedBrowseId } from './library/liked';
import { podcastsSource } from './library/podcasts';
import { Choices } from './library/choices';
import { followingWords, keepingOf, keepingWords } from './library/saves';
import { Ownership } from './playlists/ownership';
import { librarySource, playlistsSource, sidebar as sidebarList } from './library/source';
import { MenuHost } from './menu/MenuHost';
import {
  canGoBack,
  canGoForward,
  currentRoute,
  navigate,
  startingNavigation,
  storable,
  type PlayerTab,
} from './navigation';
import { ArtworkTint } from './player/ArtworkTint';
import { BlocklistContext, useBlocklistOf } from './blocked/blocklist';
import { PlayerContext } from './player/context';
import { PlaylistEdits } from './playlists/edits';
import { PlaylistHost } from './playlists/PlaylistHost';
import { PlayerBar } from './player/PlayerBar';
import { PlayerPage } from './player/PlayerPage';
import { PlayerStore } from './player/store';
import { SettingsDialog } from './settings/SettingsDialog';
import { SettingsStore } from './settings/store';
import { trackStores } from './player/tracks';
import { usePlayerShortcuts } from './player/usePlayerShortcuts';
import type { Section } from './sections';
import { Page } from './shell/Page';
import type { SearchHandle } from './shell/SearchBox';
import { Sidebar } from './shell/Sidebar';
import { Toasts } from './shell/Toasts';
import { TopBar } from './shell/TopBar';
import { useNativeFeel } from './shell/useNativeFeel';
import { useShortcuts, type Panel } from './shell/useShortcuts';
import { WindowShortcuts } from './shell/WindowShortcuts';
import { useSidebar } from './shell/useSidebar';
import { useAccount } from './useAccount';
import { useClosing } from './useClosing';
import { useOnline } from './shell/online';
import { linkedTitle, useLinks } from './useLinks';
import { useScrollMemory } from './useScrollMemory';
import { useStored } from './useStored';
import { t } from './i18n';

/** How long the site may take to list what was just liked. */
const LIKED_SETTLES = 1500;

function isCountryCode(text: string): boolean {
  return /^[A-Z]{2}$/.test(text);
}

export function App({ settings: given }: { readonly settings?: SettingsStore }): ReactElement {
  const { account, signIn, signOut, dismissNotice } = useAccount();
  const [settings] = useState(() => given ?? new SettingsStore());
  const { showDislikeButton, artworkColors, karaoke, blocked } = useSyncExternalStore(
    settings.subscribe,
    settings.snapshot,
  );
  const [navigation, dispatch] = useReducer(navigate, null, () =>
    startingNavigation(settings.snapshot().openingPage, window.localStorage.getItem('navigation')),
  );
  const sidebar = useSidebar();
  const searchRef = useRef<SearchHandle>(null);
  useNativeFeel();

  const [pages] = useState(() => new PageStore(browseSource));
  const [searches] = useState(() => new PageStore(searchSource));
  const [entities] = useState(() => new PageStore(entitySource));
  const [libraries] = useState(() => new PageStore(librarySource));
  const [podcasts] = useState(() => new PageStore(podcastsSource));
  const [playlists] = useState(() => new PageStore(playlistsSource));
  const [player] = useState(() => new PlayerStore());
  const [history] = useState(() => new HistoryStore(player.notices));
  const [tracks] = useState(trackStores);
  const [edits] = useState(
    () =>
      new PlaylistEdits(player.notices, (playlistId, shown) => {
        playlists.refresh(sidebarList);
        libraries.clear();
        // The playlist's own page, if it was opened before, is no longer what the site has.
        if (shown !== true) entities.refresh({ browseId: `VL${playlistId}`, params: null });
      }),
  );
  const [saves] = useState(
    () =>
      new Choices(
        player.notices,
        commands.setSaved,
        () => {
          playlists.refresh(sidebarList);
          libraries.clear();
          podcasts.refresh('shows');
        },
        keepingWords,
      ),
  );
  const [deletions] = useState(
    () =>
      new Choices(
        player.notices,
        (playlistId) => commands.playlistDelete(playlistId),
        (playlistId) => {
          playlists.refresh(sidebarList);
          libraries.clear();
          // Its own page, if open, has nothing to show any more.
          entities.lose({ browseId: `VL${playlistId}`, params: null });
        },
        { refused: t('Не вдалося оновити бібліотеку') },
      ),
  );
  const [ownership] = useState(() => new Ownership());
  const [follows] = useState(
    () =>
      new Choices(
        player.notices,
        commands.setSubscribed,
        () => {
          libraries.clear();
          podcasts.refresh('channels');
        },
        followingWords,
      ),
  );
  // A newly liked song is not in the list of liked ones that has already come.
  useEffect(
    () =>
      player.ratings.onLiked((videoId) => {
        const target = { browseId: likedBrowseId, params: null };
        const page = entities.get(target);
        if (page?.status !== 'loaded' || page.data.entity.kind !== 'playlist') return;
        const listed = page.data.entity.tracks.some(
          (track) => track.target.kind === 'song' && track.target.videoId === videoId,
        );
        if (listed) return;
        window.setTimeout(() => {
          entities.refresh(target);
        }, LIKED_SETTLES);
      }),
    [player, entities],
  );
  // `null` while the settings are closed; else the looks for updates asked for since they opened.
  const [settingsAsked, setSettingsAsked] = useState<number | null>(null);
  const openPanel = useCallback(
    (which: Panel) => {
      if (which === 'settings') {
        setSettingsAsked((asked) => asked ?? 0);
        return;
      }
      const failed = (): void => {
        player.notify(t('Не вдалося відкрити міні-плеєр'));
      };
      commands.openMiniPlayer().then((opened) => {
        if (!opened) failed();
      }, failed);
    },
    [player],
  );
  // The menu by the clock and the note of a new release ask for the updates.
  useEffect(() => {
    function look(): void {
      setSettingsAsked((asked) => (asked ?? 0) + 1);
    }
    window.addEventListener('rw-check-updates', look);
    return () => {
      window.removeEventListener('rw-check-updates', look);
    };
  }, []);
  useShortcuts(dispatch, searchRef, player.notices, openPanel);
  useClosing(player.notices);
  usePlayerShortcuts(player, tracks, hasSession(account));
  useEffect(() => {
    void settings.connect();
  }, [settings]);
  useEffect(() => {
    window.localStorage.setItem('navigation', storable(navigation));
  }, [navigation]);
  useEffect(() => {
    player.connect();
  }, [player]);
  const [homeFilter, setHomeFilter] = useState<string | null>(null);
  const [country, setCountry] = useStored('chartsCountry', isCountryCode);

  const route = currentRoute(navigation);
  const openedPlaylist =
    route?.kind === 'browse' && entityKindOf(route.target) === 'playlist'
      ? route.target.browseId
      : null;
  const signedIn = hasSession(account);
  // A guest is not started on a page that only asks to sign in; and the pages opened with an
  // account do not stay behind when it leaves.
  const known = account.status !== 'checking';
  const [seen, setSeen] = useState<boolean | null>(null);
  if (known && seen !== signedIn) {
    setSeen(signedIn);
    const ofAccount = navigation.section === 'library' || navigation.section === 'podcasts';
    if (seen === true || (seen === null && !signedIn && ofAccount)) dispatch({ type: 'forget' });
  }
  const online = useOnline();
  // What was playing when the network went is loaded again once it is back.
  useEffect(() => {
    commands.playerNetwork(online).catch(() => {
      // Only a page on its way out cannot tell.
    });
  }, [online]);
  const [contentRef, rememberScroll, scrollToTop] = useScrollMemory(
    JSON.stringify([navigation.section, route, homeFilter, country]),
  );

  // What a guest saw is not what the account sees, and the other way round. A layout effect,
  // because the views ask for their pages in ordinary effects: clearing has to come first, or
  // it throws away what was just asked for and nothing asks again.
  useLayoutEffect(() => {
    pages.clear();
    searches.clear();
    entities.clear();
    libraries.clear();
    podcasts.clear();
    playlists.clear();
    history.clear();
    edits.clear();
    saves.clear();
    follows.clear();
    deletions.clear();
    ownership.clear();
    player.ratings.clear();
    // What was waiting to be done was meant for the account that is gone.
    player.notices.drop();
    tracks.details.clear();
    tracks.lyrics.clear();
    tracks.related.clear();
  }, [
    signedIn,
    pages,
    searches,
    entities,
    libraries,
    podcasts,
    playlists,
    history,
    edits,
    saves,
    follows,
    deletions,
    ownership,
    player,
    tracks,
  ]);

  // Read when a menu opens: what is known by then of the lists at the side and in the library.
  const keeping = useCallback(
    (item: Item) => {
      const listed = playlists.get(sidebarList);
      const albums = libraries.get({ section: 'albums', sort: null });
      return keepingOf(
        item,
        listed?.status === 'loaded' ? listed.data : [],
        albums?.status === 'loaded' ? albums.data.items : [],
        saves.snapshot(),
      );
    },
    [playlists, libraries, saves],
  );

  const open = useCallback((target: BrowseTarget, title: string) => {
    dispatch({ type: 'open', route: { kind: 'browse', target, title } });
  }, []);

  const closePlayer = useCallback(() => {
    dispatch({ type: 'closePlayer' });
  }, []);

  function selectSection(section: Section): void {
    if (section === navigation.section) scrollToTop();
    dispatch({ type: 'select', section });
  }

  // What a link asks for. A link is someone else's choice of what to look at: nothing here
  // changes anything of the account.
  function openLink(link: MusicLink): void {
    const unnamed = { title: t('Завантаження…'), subtitle: null, artwork: null };
    switch (link.kind) {
      case 'section':
        if (link.section !== navigation.section) {
          dispatch({ type: 'select', section: link.section });
        } else {
          dispatch({ type: 'closePlayer' });
        }
        break;
      case 'history':
        if (signedIn) dispatch({ type: 'open', route: { kind: 'history' } });
        else signIn();
        break;
      case 'page':
        open({ browseId: link.browseId, params: null }, linkedTitle(link.browseId));
        break;
      case 'search':
        dispatch({ type: 'open', route: { kind: 'search', query: link.query, filter: null } });
        break;
      case 'track':
        player.start(
          { kind: 'track', videoId: link.videoId, playlistId: link.playlistId ?? null },
          unnamed,
        );
        break;
      case 'episode':
        player.start({ kind: 'episode', videoId: link.videoId }, unnamed);
        break;
      case 'mix':
        player.start({ kind: 'list', playlistId: link.playlistId }, unnamed);
        break;
      case 'browser':
        // Rust opens these itself.
        break;
    }
  }
  useLinks(known, openLink);

  const blocklist = useBlocklistOf(settings, player.notices, blocked);

  return (
    <PlayerContext value={player}>
      <BlocklistContext value={blocklist}>
        <ArtworkTint enabled={artworkColors} />
        <OpenContext value={open}>
          <PlaylistHost
            signedIn={signedIn}
            onSignIn={signIn}
            store={playlists}
            edits={edits}
            saves={saves}
            follows={follows}
            deletions={deletions}
            ownership={ownership}
          >
            <MenuHost
              signedIn={signedIn}
              keepingOf={keeping}
              onSignIn={signIn}
              onOpenPlayer={() => {
                if (!navigation.playerPage.open) dispatch({ type: 'togglePlayer', tab: null });
              }}
            >
              <WindowShortcuts navigation={navigation} dispatch={dispatch} stores={tracks} />
              <div className="shell" data-sidebar={sidebar.visible}>
                <TopBar
                  account={account}
                  section={navigation.section}
                  sidebarVisible={sidebar.visible}
                  canGoBack={canGoBack(navigation)}
                  canGoForward={canGoForward(navigation)}
                  searchRef={searchRef}
                  shownQuery={route?.kind === 'search' ? route.query : ''}
                  place={JSON.stringify([navigation.section, route])}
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
                  onHistory={() => {
                    dispatch({ type: 'open', route: { kind: 'history' } });
                  }}
                  onSettings={() => {
                    openPanel('settings');
                  }}
                />
                {sidebar.visible && (
                  <Sidebar
                    // One thing is marked: the playlist on screen, or else the section.
                    selected={
                      route?.kind === 'search' || (signedIn && openedPlaylist !== null)
                        ? null
                        : navigation.section
                    }
                    ready={account.status !== 'checking'}
                    signedIn={signedIn}
                    playlists={playlists}
                    edits={edits}
                    openedPlaylist={openedPlaylist}
                    onSelect={selectSection}
                    onSignIn={signIn}
                  />
                )}
                <main
                  ref={contentRef}
                  onScroll={rememberScroll}
                  className="content"
                  inert={navigation.playerPage.open}
                >
                  {!online && (
                    <div className="offline" role="status">
                      <p>{t('Немає з’єднання')}</p>
                      <p>
                        {t(
                          'Відкриті сторінки залишаються доступними. Усе оновиться, щойно з’явиться мережа.',
                        )}
                      </p>
                    </div>
                  )}
                  <div className="column">
                    <Page
                      section={navigation.section}
                      route={route}
                      ready={account.status !== 'checking'}
                      signedIn={signedIn}
                      pages={pages}
                      searches={searches}
                      entities={entities}
                      libraries={libraries}
                      history={history}
                      podcasts={podcasts}
                      onHistory={() => {
                        dispatch({ type: 'open', route: { kind: 'history' } });
                      }}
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
                <PlayerPage
                  open={navigation.playerPage.open}
                  tab={navigation.playerPage.tab}
                  stores={tracks}
                  karaoke={karaoke}
                  onTab={(tab: PlayerTab) => {
                    dispatch({ type: 'playerTab', tab });
                  }}
                  onClose={closePlayer}
                />
                <PlayerBar
                  pageOpen={navigation.playerPage.open}
                  pageTab={navigation.playerPage.tab}
                  stores={tracks}
                  signedIn={signedIn}
                  showDislike={showDislikeButton}
                  onSignIn={signIn}
                  onTogglePage={(tab) => {
                    dispatch({ type: 'togglePlayer', tab });
                  }}
                />
                <Toasts account={account} onDismiss={dismissNotice} />
                {settingsAsked !== null && (
                  <SettingsDialog
                    store={settings}
                    account={account}
                    asked={settingsAsked}
                    onSignOut={signOut}
                    onClose={() => {
                      setSettingsAsked(null);
                    }}
                  />
                )}
              </div>
            </MenuHost>
          </PlaylistHost>
        </OpenContext>
      </BlocklistContext>
    </PlayerContext>
  );
}
