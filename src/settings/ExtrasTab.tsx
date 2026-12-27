import { useEffect, useState, type ReactElement } from 'react';

import { commands } from '../bindings';
import { t } from '../i18n';
import { Toggle, type PanelProps } from './Toggle';

/** Whether Windows keeps notes back, asked again when the person comes back from its settings. */
function useBlocked(): boolean {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let wanted = true;
    function ask(): void {
      commands.notificationsBlocked().then(
        (answer) => {
          if (wanted) setBlocked(answer);
        },
        () => {
          // Nothing to warn of where the app cannot say.
        },
      );
    }
    ask();
    window.addEventListener('focus', ask);
    return () => {
      wanted = false;
      window.removeEventListener('focus', ask);
    };
  }, []);
  return blocked;
}

export function ExtrasTab({ settings, onChange }: PanelProps): ReactElement {
  const blocked = useBlocked();
  return (
    <>
      <div className="group">
        <Toggle
          title={t('Сповіщати про зміну треку')}
          hint={t('Коли вікно програми не активне.')}
          checked={settings.notify}
          onChange={(notify) => {
            onChange({ notify });
          }}
        />
        {settings.notify && blocked && (
          <div className="setting" role="status">
            <span>{t('Сповіщення вимкнено в параметрах Windows')}</span>
            <button
              type="button"
              className="pill"
              onClick={() => {
                void commands.openNotificationSettings();
              }}
            >
              {t('Відкрити параметри')}
            </button>
          </div>
        )}
      </div>
      <div className="group">
        <Toggle
          title={t('Караоке-тексти')}
          hint={t(
            'Підсвічує кожне слово під час співу у вкладці «Текст». Експериментально: поки вкладка відкрита, може навантажувати систему.',
          )}
          checked={settings.karaoke}
          onChange={(karaoke) => {
            onChange({ karaoke });
          }}
        />
      </div>
    </>
  );
}
