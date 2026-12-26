// The entry of the script the app puts into the player page. It runs before the page's own.
import type { PageMessage, Report } from '../src/bindings';
import { call, field, startBridge } from './bridge';

// The site asks to be kept when the app takes this window to another track, and the question
// comes up over the app although the window is hidden. This listener is registered first, so it
// ends the event before the page's own can ask.
window.addEventListener(
  'beforeunload',
  (event) => {
    event.stopImmediatePropagation();
  },
  true,
);

if (location.origin === 'https://music.youtube.com' && window.top === window) {
  // The page gets no input, and the site pauses each new track for a listener it takes to be away.
  try {
    Object.defineProperty(window, '_lact', {
      get: () => Date.now(),
      set: () => undefined,
      configurable: false,
    });
  } catch {
    // Already fixed by someone else; the page decides then.
  }

  // Taken now, before the page's own scripts could put something else in its place.
  const internals = field(window, '__TAURI_INTERNALS__');
  const page = crypto.randomUUID();
  const post = (report: Report): void => {
    const message: PageMessage = { doc: page, report };
    const sent = call(internals, 'invoke', 'player_report', { message: JSON.stringify(message) });
    // A report that does not arrive is followed by others; nothing is done about it.
    if (sent.value instanceof Promise) sent.value.catch(() => undefined);
  };

  Object.defineProperty(window, '__rwBridge', {
    value: startBridge(post),
    writable: false,
    configurable: false,
  });
}
