import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { X } from 'lucide-react';

import { commands, type CallApp, type LanguageChoice, type OpeningPage } from '../bindings';
import { sectionInfo, sections } from '../sections';
import { AccountTab } from './AccountTab';
import { ExtrasTab } from './ExtrasTab';
import { Toggle, type Change, type PanelProps } from './Toggle';
import { UpdatesTab } from './UpdatesTab';
import { keys, mouse, type Shortcut } from './shortcuts';
import type { SettingsStore } from './store';
import { t } from '../i18n';

declare global {
  interface Window {
    /** Set by the Rust side on a window made to look for updates. */
    readonly __rwCheckUpdates?: unknown;
  }
}

const tabs = [
  ['general', t('Загальні')],
  ['playback', t('Відтворення')],
  ['extras', t('Додатково')],
  ['updates', t('Оновлення')],
  ['shortcuts', t('Скорочення')],
  ['account', t('Акаунт')],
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
          hint={t('Меню відкривається правою кнопкою.')}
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

/** The apps whose use of the microphone pauses nothing. */
function Exceptions({ settings, onChange }: PanelProps): ReactElement {
  const [apps, setApps] = useState<readonly CallApp[]>([]);
  useEffect(() => {
    // Without the list there is nothing to add, and what was chosen can still be taken out.
    void commands.callApps().then(setApps, () => undefined);
  }, []);
  const chosen = settings.callExceptions;
  const nameOf = (id: string): string => apps.find((app) => app.id === id)?.name ?? id;
  const others = apps.filter((app) => !chosen.includes(app.id));
  return (
    <section aria-labelledby="exceptions-title">
      <h2 id="exceptions-title">{t('Не ставити на паузу для цих застосунків')}</h2>
      <div className="group">
        {chosen.length > 0 && (
          <ul className="exceptions">
            {chosen.map((id) => (
              <li key={id} title={id}>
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

/** What the settings window shows. */
export function SettingsWindow({ store }: { readonly store: SettingsStore }): ReactElement {
  const settings = useSyncExternalStore(store.subscribe, store.snapshot);
  const [tab, setTab] = useState<Tab>(() =>
    window.__rwCheckUpdates === true ? 'updates' : 'general',
  );
  /** Counts the times a look for updates was asked for from outside the window. */
  const [asked, setAsked] = useState(() => (window.__rwCheckUpdates === true ? 1 : 0));
  const [lost, setLost] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const change: Change = (changed) => {
    void store.change(changed).then((kept) => {
      setLost(!kept);
    });
  };

  useEffect(() => {
    function show(): void {
      setTab('updates');
      setAsked((count) => count + 1);
    }
    window.addEventListener('rw-check-updates', show);
    return () => {
      window.removeEventListener('rw-check-updates', show);
    };
  }, []);

  // Arrows move between the tabs, which the Tab key passes as one.
  function step(event: KeyboardEvent): void {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const at = tabs.findIndex(([each]) => each === tab);
    const next = tabs[(at + by + tabs.length) % tabs.length];
    if (next === undefined) return;
    setTab(next[0]);
    list.current?.querySelector<HTMLElement>(`#tab-${next[0]}`)?.focus();
  }

  return (
    <main className="settings">
      <div role="tablist" aria-label={t('Налаштування')} ref={list} onKeyDown={step}>
        {tabs.map(([each, title]) => (
          <button
            key={each}
            id={`tab-${each}`}
            type="button"
            role="tab"
            className="pill"
            aria-selected={each === tab}
            aria-controls="settings-panel"
            tabIndex={each === tab ? 0 : -1}
            onClick={() => {
              setTab(each);
              // A look asked for from outside is not made again on the way back.
              setAsked(0);
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'general' && <General settings={settings} onChange={change} />}
        {tab === 'playback' && <Playback settings={settings} onChange={change} />}
        {tab === 'extras' && <ExtrasTab settings={settings} onChange={change} />}
        {tab === 'updates' && (
          <UpdatesTab key={asked} settings={settings} onChange={change} checkNow={asked > 0} />
        )}
        {tab === 'shortcuts' && (
          <>
            <Lines title={t('Клавіші')} lines={keys} />
            <Lines title={t('Миша')} lines={mouse} />
          </>
        )}
        {tab === 'account' && <AccountTab />}
        {lost && <p role="alert">{t('Не вдалося зберегти налаштування')}</p>}
      </div>
    </main>
  );
}
