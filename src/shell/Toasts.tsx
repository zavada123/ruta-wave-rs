import { X } from 'lucide-react';
import { useSyncExternalStore, type ReactElement } from 'react';

import { noticeOf, type Account } from '../account';
import { usePlayerStore } from '../player/context';
import { t } from '../i18n';

export function Toasts({
  account,
  onDismiss,
}: {
  readonly account: Account;
  readonly onDismiss: () => void;
}): ReactElement {
  const notice = noticeOf(account);
  const { notices } = usePlayerStore();
  const short = useSyncExternalStore(notices.subscribe, notices.snapshot);
  return (
    <div className="toasts">
      {short !== null && (
        // Held while the pointer or the focus is on it, so that there is time to take it back.
        <div
          className="toast"
          onPointerEnter={() => {
            notices.pause();
          }}
          onPointerLeave={() => {
            notices.resume();
          }}
          onFocus={() => {
            notices.pause();
          }}
          onBlur={() => {
            notices.resume();
          }}
        >
          <p role="alert">{short.text}</p>
          {short.undoable && (
            <button
              type="button"
              className="pill"
              onClick={() => {
                notices.undo();
              }}
            >
              {t('Скасувати')}
            </button>
          )}
        </div>
      )}
      {account.status === 'signingIn' && (
        <p role="status" className="toast">
          {t('Увійдіть у вікні Google, що відкрилося.')}
        </p>
      )}
      {notice !== null && (
        <div className="toast">
          <p role="alert" className="error">
            {notice}
          </p>
          <button type="button" className="icon" aria-label={t('Закрити')} onClick={onDismiss}>
            <X aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
