import { Channel } from '@tauri-apps/api/core';

import { commands, type Settings } from '../bindings';

/** What holds until the app has said otherwise; Rust has the same. */
export const defaultSettings: Settings = {
  language: 'system',
  openingPage: 'lastPage',
  alwaysOnTop: false,
  resumeOnStart: true,
  showDislikeButton: true,
  podcastHostAsArtist: false,
  tray: true,
  trayClickToggles: false,
  hideFromTaskbar: false,
  openAtLogin: false,
  notify: true,
  artworkColors: true,
  karaoke: false,
  checkUpdates: true,
  notifyUpdates: true,
  betaUpdates: false,
  pauseDuringCalls: true,
  resumeAfterCall: true,
  callExceptions: [],
  blocked: [],
  skipDisliked: true,
};

/** The settings as the app keeps them, in whichever window asks. */
export class SettingsStore {
  #settings = defaultSettings;
  readonly #listeners = new Set<() => void>();
  #connected: Promise<void> | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): Settings => this.#settings;

  /** Asks for the settings now and on every change; answers once they have come, or cannot. */
  connect(): Promise<void> {
    this.#connected ??= new Promise((resolve) => {
      const updates = new Channel<Settings>((settings) => {
        this.#set(settings);
        resolve();
      });
      commands.settingsSubscribe(updates).catch(() => {
        // Asked again the next time something connects.
        this.#connected = null;
        resolve();
      });
    });
    return this.#connected;
  }

  /** Changes a choice. Answers whether it will still be there at the next launch. */
  change(change: Partial<Settings>): Promise<boolean> {
    const next = { ...this.#settings, ...change };
    this.#set(next);
    return commands.settingsSet(next).catch(() => false);
  }

  #set(settings: Settings): void {
    this.#settings = settings;
    for (const listener of this.#listeners) listener();
  }
}
