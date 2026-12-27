import './harden';

import { getCurrentWindow } from '@tauri-apps/api/window';
import { StrictMode, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { language } from './i18n';
import { MiniPlayer } from './mini/MiniPlayer';
import { PlayerStore } from './player/store';
import { SettingsWindow } from './settings/SettingsWindow';
import { SettingsStore } from './settings/store';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('index.html has no #root element');
}

/** How long the app waits to be told what to open on. */
const SETTINGS_WAIT = 1000;

document.documentElement.lang = language;

const root = createRoot(container);
const show = (page: ReactElement): void => {
  root.render(<StrictMode>{page}</StrictMode>);
};

// One page serves every window of the app; the window's label says which it is.
const label = getCurrentWindow().label;
if (label === 'mini') show(<MiniPlayer player={new PlayerStore()} />);
else {
  const settings = new SettingsStore();
  void Promise.race([
    settings.connect(),
    new Promise<void>((resolve) => window.setTimeout(resolve, SETTINGS_WAIT)),
  ]).then(() => {
    show(label === 'settings' ? <SettingsWindow store={settings} /> : <App settings={settings} />);
  });
}
