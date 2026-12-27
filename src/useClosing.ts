import { useEffect } from 'react';
import { Channel } from '@tauri-apps/api/core';

import { commands } from './bindings';
import type { Notices } from './shell/notices';

/** When the app quits, what still waits for its message is sent first. */
export function useClosing(notices: Notices): void {
  useEffect(() => {
    const closing = new Channel<null>(() => {
      void notices.commitNow().finally(() => commands.closingDone());
    });
    commands.closingSubscribe(closing).catch(() => {
      // Only a page on its way out cannot ask, and it has nothing left to send.
    });
  }, [notices]);
}
