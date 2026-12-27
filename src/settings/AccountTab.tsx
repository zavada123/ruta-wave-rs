import { useEffect, useState, type ReactElement } from 'react';

import { hasSession, noticeOf, type Account } from '../account';
import { commands, type AccountInfo } from '../bindings';
import { t } from '../i18n';

/** Who is signed in, and the way out. */
export function AccountTab({
  account,
  onSignOut,
}: {
  readonly account: Account;
  readonly onSignOut: () => void;
}): ReactElement {
  const signedIn = hasSession(account);
  // `null` while it is being read.
  const [info, setInfo] = useState<AccountInfo | null>(null);

  useEffect(() => {
    if (!signedIn) return;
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
  }, [signedIn]);

  if (!signedIn || info?.kind === 'signedOut') {
    return (
      <p className="account-guest">
        {t('Ви не ввійшли. Увійдіть, щоб ставити вподобання й бачити свою бібліотеку.')}
      </p>
    );
  }
  if (info === null) return <p role="status">{t('Завантаження…')}</p>;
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
      <button
        type="button"
        className="pill"
        disabled={account.status === 'signingOut'}
        onClick={onSignOut}
      >
        {t('Вийти')}
      </button>
      {/* Signed in still, with something to say: the way out did not work. */}
      {noticeOf(account) !== null && (
        <p role="alert">{t('Не вдалося вийти з облікового запису')}</p>
      )}
    </div>
  );
}
