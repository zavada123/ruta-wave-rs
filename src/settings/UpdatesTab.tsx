import { useEffect, useEffectEvent, useState, type ReactElement } from 'react';

import { commands, type UpdateInfo } from '../bindings';
import { language, t } from '../i18n';
import { Toggle, type PanelProps } from './Toggle';

type Look = 'idle' | 'checking' | 'checked' | 'failed';

const when = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });

/** The version in use, and whether there is a newer one. */
export function UpdatesTab({
  settings,
  onChange,
  checkNow,
}: PanelProps & {
  /** Whether the person came here to have a look made at once. */
  readonly checkNow: boolean;
}): ReactElement {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [look, setLook] = useState<Look>(checkNow ? 'checking' : 'idle');

  function answered(reply: UpdateInfo | null): void {
    if (reply === null) {
      setLook('failed');
      return;
    }
    setInfo(reply);
    setLook('checked');
  }

  function check(betas: boolean): void {
    setLook('checking');
    commands.checkUpdates(betas).then(answered, () => {
      setLook('failed');
    });
  }

  // What is asked on arrival; a later change of the channel looks by itself.
  const arrive = useEffectEvent(() => ({
    looking: checkNow,
    reply: checkNow ? commands.checkUpdates(settings.betaUpdates) : commands.updateInfo(),
  }));
  useEffect(() => {
    let wanted = true;
    const { looking, reply } = arrive();
    reply.then(
      (answer) => {
        if (!wanted) return;
        if (answer !== null) setInfo(answer);
        if (looking) setLook(answer === null ? 'failed' : 'checked');
      },
      () => {
        if (wanted && looking) setLook('failed');
      },
    );
    return () => {
      wanted = false;
    };
  }, []);

  const newer = info?.newer ?? null;
  const checkedAt = info?.checkedAt ?? null;
  return (
    <>
      <div className="group">
        <div className="setting">
          <span>
            {info !== null && t('Версія {version}', { version: info.version })}
            <small>
              {checkedAt === null
                ? t('Ще не перевірялося')
                : t('Остання перевірка: {when}', { when: when.format(checkedAt * 1000) })}
            </small>
          </span>
          <button
            type="button"
            className="pill"
            disabled={look === 'checking'}
            onClick={() => {
              check(settings.betaUpdates);
            }}
          >
            {t('Перевірити зараз')}
          </button>
        </div>
        <div className="setting" role="status">
          {look === 'checking' && <span>{t('Перевіряю…')}</span>}
          {look === 'failed' && <span>{t('Не вдалося перевірити оновлення')}</span>}
          {look === 'checked' && newer === null && <span>{t('У вас найновіша версія')}</span>}
          {look !== 'checking' && newer !== null && (
            <>
              <span>{t('Доступна RutaWave {version}', { version: newer.version })}</span>
              <button
                type="button"
                className="pill"
                onClick={() => {
                  void commands.openUpdate();
                }}
              >
                {t('Завантажити')}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="group">
        <Toggle
          title={t('Перевіряти автоматично')}
          hint={t('Раз на добу.')}
          checked={settings.checkUpdates}
          onChange={(checkUpdates) => {
            onChange({ checkUpdates });
          }}
        />
        <Toggle
          title={t('Сповіщати про нові версії')}
          hint={t('Коли вікно програми не активне.')}
          checked={settings.checkUpdates && settings.notifyUpdates}
          disabled={!settings.checkUpdates}
          onChange={(notifyUpdates) => {
            onChange({ notifyUpdates });
          }}
        />
        <label className="setting">
          <span>{t('Канал')}</span>
          <select
            value={settings.betaUpdates ? 'beta' : 'stable'}
            onChange={(event) => {
              const betaUpdates = event.target.value === 'beta';
              onChange({ betaUpdates });
              check(betaUpdates);
            }}
          >
            <option value="stable">{t('Стабільний')}</option>
            <option value="beta">{t('Бета')}</option>
          </select>
        </label>
      </div>
    </>
  );
}
