import { X } from 'lucide-react';
import type { ReactElement } from 'react';

import { noticeOf, type Account } from '../account';

export function Toasts({
  account,
  onDismiss,
}: {
  readonly account: Account;
  readonly onDismiss: () => void;
}): ReactElement {
  const notice = noticeOf(account);
  return (
    <div className="toasts">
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
