import { expect, test as base, type Locator, type Page } from '@playwright/test';

import type { Session, SignInReply } from '../../src/bindings';

declare global {
  interface Window {
    readonly appCommand: (command: string) => Promise<unknown>;
  }
}

interface Options {
  readonly session?: Session;
  readonly signIn?: SignInReply;
  readonly signOut?: Session;
  /** Holds the sign-in answer back, as a person at the Google window would. */
  readonly signInGate?: Promise<void>;
}

/** Plays the Rust side: answers the app's commands and records which ones were called. */
export async function mockApp(page: Page, options: Options = {}): Promise<string[]> {
  const called: string[] = [];
  await page.exposeFunction('appCommand', async (command: string): Promise<unknown> => {
    called.push(command);
    switch (command) {
      case 'session_status':
        return options.session ?? ({ kind: 'signedOut' } satisfies Session);
      case 'sign_in':
        await options.signInGate;
        return options.signIn ?? ({ kind: 'signedIn' } satisfies SignInReply);
      case 'sign_out':
        return options.signOut ?? ({ kind: 'signedOut' } satisfies Session);
      default:
        throw new Error(`unexpected command ${command}`);
    }
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: { invoke: async (command: string) => window.appCommand(command) },
    });
  });
  return called;
}

/** Every test fails on a script error or anything the content security policy blocks. */
export const test = base.extend<{ cleanConsole: undefined }>({
  cleanConsole: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/** The sign-in button in the top bar, as opposed to the offers inside the pages. */
export function topSignIn(page: Page): Locator {
  return page.getByRole('banner').getByRole('button', { name: /^(Увійти|Вхід…)$/ });
}

export { expect };
