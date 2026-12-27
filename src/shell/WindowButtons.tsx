import { getCurrentWindow } from '@tauri-apps/api/window';
import { Copy, Minus, Square, X } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import { t } from '../i18n';

/**
 * Minimize, maximize and close, in the corner where Windows has them: the window has no title
 * bar, as the original's has none. The Tab key passes them by, as it does those of Windows.
 */
export function WindowButtons(): ReactElement {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let wanted = true;
    // Maximizing and restoring both change the size of the page.
    function read(): void {
      getCurrentWindow()
        .isMaximized()
        .then(
          (is) => {
            if (wanted) setMaximized(is);
          },
          () => {
            // Only a window on its way out cannot say.
          },
        );
    }
    read();
    window.addEventListener('resize', read);
    return () => {
      wanted = false;
      window.removeEventListener('resize', read);
    };
  }, []);

  return (
    <div className="window-buttons">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('Згорнути')}
        onClick={() => {
          void getCurrentWindow().minimize();
        }}
      >
        <Minus aria-hidden />
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={maximized ? t('Відновити') : t('Розгорнути')}
        onClick={() => {
          void getCurrentWindow().toggleMaximize();
        }}
      >
        {maximized ? <Copy aria-hidden /> : <Square aria-hidden />}
      </button>
      <button
        type="button"
        tabIndex={-1}
        className="window-close"
        aria-label={t('Закрити вікно')}
        onClick={() => {
          // As the button of Windows would: the app decides whether that quits it.
          void getCurrentWindow().close();
        }}
      >
        <X aria-hidden />
      </button>
    </div>
  );
}
