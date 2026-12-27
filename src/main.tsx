import './harden';

import { getCurrentWindow } from '@tauri-apps/api/window';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { SettingsWindow } from './settings/SettingsWindow';
import { SettingsStore } from './settings/store';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('index.html has no #root element');
}

/** How long the app waits to be told what to open on. */
const SETTINGS_WAIT = 1000;

const root = createRoot(container);
const settings = new SettingsStore();
const forSettings = getCurrentWindow().label === 'settings';

function render(): void {
  root.render(
    <StrictMode>
      {forSettings ? <SettingsWindow store={settings} /> : <App settings={settings} />}
    </StrictMode>,
  );
}

void Promise.race([
  settings.connect(),
  new Promise<void>((resolve) => window.setTimeout(resolve, SETTINGS_WAIT)),
]).then(render);
