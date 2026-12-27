import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  AppWindow,
  CirclePlay,
  CircleUserRound,
  Keyboard,
  Music,
  Puzzle,
  RefreshCw,
  Settings,
  UserRound,
  X,
} from 'lucide-react';

import type { Account } from '../account';
import { commands, type CallApp, type LanguageChoice, type OpeningPage } from '../bindings';
import { sectionInfo, sections } from '../sections';
import { WindowButtons } from '../shell/WindowButtons';
import { AccountTab } from './AccountTab';
import { ExtrasTab } from './ExtrasTab';
import { Toggle, type Change, type PanelProps } from './Toggle';
import { UpdatesTab } from './UpdatesTab';
import { keys, mouse, type Shortcut } from './shortcuts';
import type { SettingsStore } from './store';
import { t } from '../i18n';

const tabs = [
  ['general', t('Загальні'), Settings],
  ['playback', t('Відтворення'), CirclePlay],
  ['extras', t('Додатково'), Puzzle],
  ['updates', t('Оновлення'), RefreshCw],
  ['shortcuts', t('Скорочення'), Keyboard],
  ['account', t('Акаунт'), CircleUserRound],
] as const;

type Tab = (typeof tabs)[number][0];

const openingPages: readonly (readonly [OpeningPage, string])[] = [
  ['lastPage', t('Остання сторінка')],
  ...sections.map((section) => [section, sectionInfo[section].title] as const),
];

const languages: readonly (readonly [LanguageChoice, string])[] = [
  ['system', t('Системна')],
  ['en', 'English'],
  ['uk', t('Українська')],
];

/** The language of the app, which takes a new start to change. */
function Language({ settings, onChange }: PanelProps): ReactElement {
  const [waits, setWaits] = useState(false);
  useEffect(() => {
    let wanted = true;
    commands.languageChanges(settings.language).then(
      (changes) => {
        if (wanted) setWaits(changes);
      },
      () => {
        // Nothing to offer where the app cannot say.
      },
    );
    return () => {
      wanted = false;
    };
  }, [settings.language]);

  return (
    <div className="group">
      <label className="setting">
        <span>{t('Мова')}</span>
        <select
          value={settings.language}
          onChange={(event) => {
            const chosen = languages.find(([choice]) => choice === event.target.value);
            if (chosen !== undefined) onChange({ language: chosen[0] });
          }}
        >
          {languages.map(([choice, title]) => (
            <option key={choice} value={choice}>
              {title}
            </option>
          ))}
        </select>
      </label>
      {waits && (
        <div className="setting" role="status">
          <span>{t('Перезапустіть RutaWave, щоб застосувати мову')}</span>
          <button
            type="button"
            className="pill"
            onClick={() => {
              void commands.restartApp();
            }}
          >
            {t('Перезапустити')}
          </button>
        </div>
      )}
    </div>
  );
}

function General({ settings, onChange }: PanelProps): ReactElement {
  return (
    <>
      <Language settings={settings} onChange={onChange} />
      <div className="group">
        <label className="setting">
          <span>{t('Відкривати на')}</span>
          <select
            value={settings.openingPage}
            onChange={(event) => {
              const chosen = openingPages.find(([page]) => page === event.target.value);
              if (chosen !== undefined) onChange({ openingPage: chosen[0] });
            }}
          >
            {openingPages.map(([page, title]) => (
              <option key={page} value={page}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <Toggle
          title={t('Відкривати під час входу в систему')}
          checked={settings.openAtLogin}
          onChange={(openAtLogin) => {
            onChange({ openAtLogin });
          }}
        />
      </div>
      <div className="group">
        <Toggle
          title={t('Значок у треї')}
          hint={t('Закриття вікна залишає музику грати. Вийти можна з меню значка.')}
          checked={settings.tray}
          onChange={(tray) => {
            onChange({ tray });
          }}
        />
        <Toggle
          title={t('Клік по значку ставить паузу')}
          hint={t('Без цього клік відкриває вікно. Меню відкривається правою кнопкою.')}
          checked={settings.tray && settings.trayClickToggles}
          disabled={!settings.tray}
          onChange={(trayClickToggles) => {
            onChange({ trayClickToggles });
          }}
        />
        <Toggle
          title={t('Прибрати з панелі задач')}
          hint={t('Вікно відкривається з меню значка.')}
          checked={settings.tray && settings.hideFromTaskbar}
          disabled={!settings.tray}
          onChange={(hideFromTaskbar) => {
            onChange({ hideFromTaskbar });
          }}
        />
      </div>
      <div className="group">
        <Toggle
          title={t('Тримати вікно поверх інших')}
          checked={settings.alwaysOnTop}
          onChange={(alwaysOnTop) => {
            onChange({ alwaysOnTop });
          }}
        />
        <Toggle
          title={t('Кольори обкладинки')}
          checked={settings.artworkColors}
          onChange={(artworkColors) => {
            onChange({ artworkColors });
          }}
        />
      </div>
    </>
  );
}

/** An app's own icon, or a plain one where Windows gave none. */
function AppIcon({ src }: { readonly src: string | null }): ReactElement {
  return src === null ? (
    <AppWindow className="app-icon" aria-hidden />
  ) : (
    <img className="app-icon" src={src} alt="" />
  );
}

/** The apps whose use of the microphone pauses nothing. */
function Exceptions({ settings, onChange }: PanelProps): ReactElement {
  const [apps, setApps] = useState<readonly CallApp[]>([]);
  useEffect(() => {
    // Without the list there is nothing to add, and what was chosen can still be taken out.
    void commands.callApps().then(setApps, () => undefined);
  }, []);
  const chosen = settings.callExceptions;
  const nameOf = (id: string): string => apps.find((app) => app.id === id)?.name ?? id;
  const iconOf = (id: string): string | null => apps.find((app) => app.id === id)?.icon ?? null;
  const others = apps.filter((app) => !chosen.includes(app.id));
  return (
    <section aria-labelledby="exceptions-title">
      <h2 id="exceptions-title">{t('Не ставити на паузу для цих застосунків')}</h2>
      <div className="group">
        {chosen.length > 0 && (
          <ul className="exceptions">
            {chosen.map((id) => (
              <li key={id} title={id}>
                <AppIcon src={iconOf(id)} />
                <span>{nameOf(id)}</span>
                <button
                  type="button"
                  className="icon"
                  aria-label={t('Прибрати {name}', { name: nameOf(id) })}
                  onClick={() => {
                    onChange({ callExceptions: chosen.filter((other) => other !== id) });
                  }}
                >
                  <X aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label className="setting">
          <span>
            {t('Додати застосунок')}
            <small>
              {t('Тут ті, що вже користувалися мікрофоном. Їхні дзвінки буде проігноровано.')}
            </small>
          </span>
          <select
            aria-label={t('Додати застосунок')}
            value=""
            disabled={others.length === 0}
            onChange={(event) => {
              if (event.target.value !== '') {
                onChange({ callExceptions: [...chosen, event.target.value] });
              }
            }}
          >
            <option value="">{t('Вибрати…')}</option>
            {others.map((app) => (
              <option key={app.id} value={app.id}>
                {app.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

/** The songs and artists that are never played, each with a way out of the list. */
function Blocklisted({ settings, onChange }: PanelProps): ReactElement {
  const { blocked } = settings;
  return (
    <section aria-labelledby="blocked-title">
      <h2 id="blocked-title">{t('Чорний список')}</h2>
      <div className="group">
        {blocked.length === 0 ? (
          <p className="setting">
            <small>
              {t(
                'Тут з’являться пісні й виконавці, яких ви вирішите не слухати. Додати їх можна з меню пісні.',
              )}
            </small>
          </p>
        ) : (
          <ul className="exceptions">
            {blocked.map((entry) => (
              <li key={entry.kind === 'song' ? entry.videoId : (entry.browseId ?? entry.name)}>
                {entry.kind === 'song' ? (
                  <Music className="app-icon" aria-hidden />
                ) : (
                  <UserRound className="app-icon" aria-hidden />
                )}
                <span>{entry.name}</span>
                <button
                  type="button"
                  className="icon"
                  aria-label={t('Прибрати {name}', { name: entry.name })}
                  onClick={() => {
                    onChange({ blocked: blocked.filter((other) => other !== entry) });
                  }}
                >
                  <X aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Playback({ settings, onChange }: PanelProps): ReactElement {
  return (
    <>
      <div className="group">
        <Toggle
          title={t('Відновлювати останній трек при запуску')}
          hint={t('Трек відкривається на паузі там, де ви зупинилися.')}
          checked={settings.resumeOnStart}
          onChange={(resumeOnStart) => {
            onChange({ resumeOnStart });
          }}
        />
        <Toggle
          title={t('Показувати кнопку дизлайка')}
          checked={settings.showDislikeButton}
          onChange={(showDislikeButton) => {
            onChange({ showDislikeButton });
          }}
        />
        <Toggle
          title={t('Пропускати пісні з «Не подобається»')}
          hint={t('Пісня, яку ви вибрали самі, все одно гратиме.')}
          checked={settings.skipDisliked}
          onChange={(skipDisliked) => {
            onChange({ skipDisliked });
          }}
        />
        <Toggle
          title={t('Показувати ведучого подкасту як виконавця')}
          hint={t('Якщо вимкнено, показується власник каналу. Діє з наступного епізоду.')}
          checked={settings.podcastHostAsArtist}
          onChange={(podcastHostAsArtist) => {
            onChange({ podcastHostAsArtist });
          }}
        />
      </div>
      <div className="group">
        <Toggle
          title={t('Пауза під час дзвінків')}
          hint={t('Коли інший застосунок записує з мікрофона, наприклад під час дзвінка.')}
          checked={settings.pauseDuringCalls}
          onChange={(pauseDuringCalls) => {
            onChange({ pauseDuringCalls });
          }}
        />
        <Toggle
          title={t('Продовжити після дзвінка')}
          hint={t('Лише якщо паузу поставив RutaWave і ви не керували відтворенням.')}
          checked={settings.pauseDuringCalls && settings.resumeAfterCall}
          disabled={!settings.pauseDuringCalls}
          onChange={(resumeAfterCall) => {
            onChange({ resumeAfterCall });
          }}
        />
      </div>
      <Blocklisted settings={settings} onChange={onChange} />
      <Exceptions settings={settings} onChange={onChange} />
    </>
  );
}

function Lines({
  title,
  lines,
}: {
  readonly title: string;
  readonly lines: readonly Shortcut[];
}): ReactElement {
  return (
    <table className="group">
      <caption>{title}</caption>
      <tbody>
        {lines.map(([does, how]) => (
          <tr key={does}>
            <th scope="row">{does}</th>
            <td>{how}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The settings over the app, with the tabs of the original's settings window. */
export function SettingsDialog({
  store,
  account,
  asked,
  onSignOut,
  onClose,
}: {
  readonly store: SettingsStore;
  readonly account: Account;
  /** How many looks for updates have been asked for from outside since it opened. */
  readonly asked: number;
  readonly onSignOut: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const settings = useSyncExternalStore(store.subscribe, store.snapshot);
  const [tab, setTab] = useState<Tab>(() => (asked > 0 ? 'updates' : 'general'));
  /** The look the updates make as they are shown; none when they are come back to. */
  const [look, setLook] = useState(asked);
  const [seen, setSeen] = useState(asked);
  if (seen !== asked) {
    setSeen(asked);
    setLook(asked);
    setTab('updates');
  }
  /** Why the last change did not take, if it did not. */
  const [lost, setLost] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // On the dialog itself, so that no tab is ringed before a key asks for one.
    element?.focus();
    return () => {
      element?.close();
    };
  }, []);

  const change: Change = (changed) => {
    void store.change(changed).then((kept) => {
      // Windows can refuse the start at sign-in; the switch then shows what it really has.
      const refused =
        changed.openAtLogin !== undefined && store.snapshot().openAtLogin !== changed.openAtLogin;
      if (kept) setLost(null);
      else if (refused) setLost(t('Не вдалося змінити запуск під час входу в систему'));
      else setLost(t('Не вдалося зберегти налаштування'));
    });
  };

  function show(next: Tab): void {
    setTab(next);
    setLook(0);
  }

  // Arrows move between the tabs, which the Tab key passes as one.
  function step(event: KeyboardEvent): void {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const at = tabs.findIndex(([each]) => each === tab);
    const next = tabs[(at + by + tabs.length) % tabs.length];
    if (next === undefined) return;
    show(next[0]);
    list.current?.querySelector<HTMLElement>(`#tab-${next[0]}`)?.focus();
  }

  return (
    <dialog
      className="settings"
      ref={dialog}
      tabIndex={-1}
      aria-label={t('Налаштування')}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Only the dimmed app around it is the dialog itself.
        if (event.target === event.currentTarget) onClose();
      }}
      // What is pressed here plays, skips and opens nothing behind.
      onKeyDown={(event) => {
        event.stopPropagation();
      }}
    >
      {/* A dialog leaves the rest of the page dead, and the window still has to be had. */}
      <WindowButtons />
      <div className="settings-body">
        <h1>{tabs.find(([each]) => each === tab)?.[1]}</h1>
        <div role="tablist" aria-label={t('Налаштування')} ref={list} onKeyDown={step}>
          {tabs.map(([each, title, Icon]) => (
            <button
              key={each}
              id={`tab-${each}`}
              type="button"
              role="tab"
              aria-selected={each === tab}
              aria-controls="settings-panel"
              tabIndex={each === tab ? 0 : -1}
              onClick={() => {
                show(each);
              }}
            >
              <Icon aria-hidden />
              {title}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon settings-close"
          aria-label={t('Закрити')}
          onClick={onClose}
        >
          <X aria-hidden />
        </button>
        <div id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'general' && <General settings={settings} onChange={change} />}
          {tab === 'playback' && <Playback settings={settings} onChange={change} />}
          {tab === 'extras' && <ExtrasTab settings={settings} onChange={change} />}
          {tab === 'updates' && (
            <UpdatesTab key={look} settings={settings} onChange={change} checkNow={look > 0} />
          )}
          {tab === 'shortcuts' && (
            <>
              <Lines title={t('Клавіші')} lines={keys} />
              <Lines title={t('Миша')} lines={mouse} />
            </>
          )}
          {tab === 'account' && <AccountTab account={account} onSignOut={onSignOut} />}
          {lost !== null && <p role="alert">{lost}</p>}
        </div>
      </div>
    </dialog>
  );
}
