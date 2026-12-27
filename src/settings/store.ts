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
  /** Changes on their way to the app, and the last it told meanwhile. */
  #changing = 0;
  #told: Settings | null = null;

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
        // What is told while a change is on its way may be from before it, and would undo it
        // on screen. The last word counts, once every change is through.
        if (this.#changing === 0) this.#set(settings);
        else this.#told = settings;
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
    this.#changing += 1;
    return commands
      .settingsSet(next)
      .catch(() => false)
      .finally(() => {
        this.#changing -= 1;
        if (this.#changing === 0 && this.#told !== null) {
          this.#set(this.#told);
          this.#told = null;
        }
      });
  }

  #set(settings: Settings): void {
    this.#settings = settings;
    for (const listener of this.#listeners) listener();
  }
}
