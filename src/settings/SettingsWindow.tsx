import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { X } from 'lucide-react';

import { commands, type CallApp, type OpeningPage, type Settings } from '../bindings';
import { sectionInfo, sections } from '../sections';
import { keys, mouse, type Shortcut } from './shortcuts';
import type { SettingsStore } from './store';

const tabs = [
  ['general', 'Загальні'],
  ['playback', 'Відтворення'],
  ['shortcuts', 'Скорочення'],
] as const;

type Tab = (typeof tabs)[number][0];

type Change = (change: Partial<Settings>) => void;

interface PanelProps {
  readonly settings: Settings;
  readonly onChange: Change;
}

const openingPages: readonly (readonly [OpeningPage, string])[] = [
  ['lastPage', 'Остання сторінка'],
  ...sections.map((section) => [section, sectionInfo[section].title] as const),
];

function Toggle({
  title,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactElement {
  return (
    <label className="setting">
      <span>
        {title}
        {hint !== undefined && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
    </label>
  );
}

function General({ settings, onChange }: PanelProps): ReactElement {
  return (
    <>
      <div className="group">
        <label className="setting">
          <span>Відкривати на</span>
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
          title="Відкривати під час входу в систему"
          checked={settings.openAtLogin}
          onChange={(openAtLogin) => {
            onChange({ openAtLogin });
          }}
        />
        <Toggle
          title="Сповіщати про зміну треку"
          hint="Коли вікно програми не активне."
          checked={settings.notify}
          onChange={(notify) => {
            onChange({ notify });
          }}
        />
      </div>
      <div className="group">
        <Toggle
          title="Значок у треї"
          hint="Закриття вікна залишає музику грати. Вийти можна з меню значка."
          checked={settings.tray}
          onChange={(tray) => {
            onChange({ tray });
          }}
        />
        <Toggle
          title="Клік по значку ставить паузу"
          hint="Меню відкривається правою кнопкою."
          checked={settings.tray && settings.trayClickToggles}
          disabled={!settings.tray}
          onChange={(trayClickToggles) => {
            onChange({ trayClickToggles });
          }}
        />
        <Toggle
          title="Прибрати з панелі задач"
          hint="Вікно відкривається з меню значка."
          checked={settings.tray && settings.hideFromTaskbar}
          disabled={!settings.tray}
          onChange={(hideFromTaskbar) => {
            onChange({ hideFromTaskbar });
          }}
        />
      </div>
      <div className="group">
        <Toggle
          title="Тримати вікно поверх інших"
          checked={settings.alwaysOnTop}
          onChange={(alwaysOnTop) => {
            onChange({ alwaysOnTop });
          }}
        />
        <Toggle
          title="Кольори обкладинки"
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
      <h2 id="exceptions-title">Не ставити на паузу для цих застосунків</h2>
      <div className="group">
        {chosen.length > 0 && (
          <ul className="exceptions">
            {chosen.map((id) => (
              <li key={id} title={id}>
                <span>{nameOf(id)}</span>
                <button
                  type="button"
                  className="icon"
                  aria-label={`Прибрати ${nameOf(id)}`}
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
            Додати застосунок
            <small>Тут ті, що вже користувалися мікрофоном. Їхні дзвінки буде проігноровано.</small>
          </span>
          <select
            aria-label="Додати застосунок"
            value=""
            disabled={others.length === 0}
            onChange={(event) => {
              if (event.target.value !== '') {
                onChange({ callExceptions: [...chosen, event.target.value] });
              }
            }}
          >
            <option value="">Вибрати…</option>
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
          title="Відновлювати останній трек при запуску"
          hint="Трек відкривається на паузі там, де ви зупинилися."
          checked={settings.resumeOnStart}
          onChange={(resumeOnStart) => {
            onChange({ resumeOnStart });
          }}
        />
        <Toggle
          title="Показувати кнопку дизлайка"
          checked={settings.showDislikeButton}
          onChange={(showDislikeButton) => {
            onChange({ showDislikeButton });
          }}
        />
      </div>
      <div className="group">
        <Toggle
          title="Пауза під час дзвінків"
          hint="Коли інший застосунок записує з мікрофона, наприклад під час дзвінка."
          checked={settings.pauseDuringCalls}
          onChange={(pauseDuringCalls) => {
            onChange({ pauseDuringCalls });
          }}
        />
        <Toggle
          title="Продовжити після дзвінка"
          hint="Лише якщо паузу поставив RutaWave і ви не керували відтворенням."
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
  const [tab, setTab] = useState<Tab>('general');
  const [lost, setLost] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const change: Change = (changed) => {
    void store.change(changed).then((kept) => {
      setLost(!kept);
    });
  };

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
      <div role="tablist" aria-label="Налаштування" ref={list} onKeyDown={step}>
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
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'general' && <General settings={settings} onChange={change} />}
        {tab === 'playback' && <Playback settings={settings} onChange={change} />}
        {tab === 'shortcuts' && (
          <>
            <Lines title="Клавіші" lines={keys} />
            <Lines title="Миша" lines={mouse} />
          </>
        )}
        {lost && <p role="alert">Не вдалося зберегти налаштування</p>}
      </div>
    </main>
  );
}
