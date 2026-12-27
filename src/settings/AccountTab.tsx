import { useEffect, useState, type ReactElement } from 'react';

import { commands, type AccountInfo } from '../bindings';
import { t } from '../i18n';

/** Who is signed in, and the way out. */
export function AccountTab(): ReactElement {
  // `null` while it is being read.
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let wanted = true;
    commands.accountInfo().then(
      (answer) => {
        if (wanted) setInfo(answer);
      },
      () => {
        if (wanted) setInfo({ kind: 'failed' });
      },
    );
    return () => {
      wanted = false;
    };
  }, []);

  function signOut(): void {
    setSigningOut(true);
    setRefused(false);
    commands.signOut().then(
      (session) => {
        setSigningOut(false);
        if (session.kind === 'signedOut') setInfo({ kind: 'signedOut' });
        else setRefused(true);
      },
      () => {
        setSigningOut(false);
        setRefused(true);
      },
    );
  }

  if (info === null) return <p role="status">{t('Завантаження…')}</p>;
  if (info.kind === 'signedOut') {
    return (
      <p className="account-guest">
        {t(
          'Ви не ввійшли. Увійдіть у головному вікні, щоб ставити вподобання й бачити свою бібліотеку.',
        )}
      </p>
    );
  }
  return (
    <div className="group">
      {info.kind === 'loaded' ? (
        <div className="setting">
          <span>{t('Ви ввійшли як')}</span>
          <span className="account-name">
            {info.account.name}
            {typeof info.account.handle === 'string' && <small>{info.account.handle}</small>}
          </span>
        </div>
      ) : (
        <p className="setting">{t('Не вдалося завантажити ваш обліковий запис')}</p>
      )}
      <button type="button" className="pill" disabled={signingOut} onClick={signOut}>
        {t('Вийти')}
      </button>
      {refused && <p role="alert">{t('Не вдалося вийти з облікового запису')}</p>}
    </div>
  );
}
