import { X } from 'lucide-react';
import type { ReactElement } from 'react';

import { noticeOf, type Account } from '../account';
import { usePlayer } from '../player/context';

export function Toasts({
  account,
  onDismiss,
}: {
  readonly account: Account;
  readonly onDismiss: () => void;
}): ReactElement {
  const notice = noticeOf(account);
  const playerNotice = usePlayer((snapshot) => snapshot.notice);
  return (
    <div className="toasts">
      {playerNotice !== null && (
        <p role="alert" className="toast">
          {playerNotice}
        </p>
      )}
      {account.status === 'signingIn' && (
        <p role="status" className="toast">
          Увійдіть у вікні Google, що відкрилося.
        </p>
      )}
      {notice !== null && (
        <div className="toast">
          <p role="alert">{notice}</p>
          <button type="button" className="icon" aria-label="Закрити" onClick={onDismiss}>
            <X aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
