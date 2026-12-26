import { useEffect, useState, type ReactElement } from 'react';

import { afterSignIn, afterSignOut, afterStatus, unreachable, type Account } from './account';
import { commands } from './bindings';

const statusText: Record<Account['status'], string> = {
  checking: 'Перевіряю вхід…',
  signedOut: 'Ви не увійшли.',
  signingIn: 'Увійдіть у вікні Google, що відкрилося.',
  signedIn: 'Ви увійшли.',
  signingOut: 'Виходжу…',
};

export function AccountPanel(): ReactElement {
  const [account, setAccount] = useState<Account>({ status: 'checking' });

  useEffect(() => {
    let active = true;
    commands.sessionStatus().then(
      (session) => {
        if (active) setAccount(afterStatus(session));
      },
      () => {
        if (active) setAccount({ status: 'signedOut', notice: unreachable });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  function signIn(): void {
    setAccount({ status: 'signingIn' });
    commands.signIn().then(
      (reply) => {
        setAccount(afterSignIn(reply));
      },
      () => {
        setAccount({ status: 'signedOut', notice: unreachable });
      },
    );
  }

  function signOut(): void {
    setAccount({ status: 'signingOut' });
    commands.signOut().then(
      (session) => {
        setAccount(afterSignOut(session));
      },
      () => {
        setAccount({ status: 'signedIn', notice: unreachable });
      },
    );
  }

  const notice =
    account.status === 'signedOut' || account.status === 'signedIn' ? account.notice : null;
  const signedIn = account.status === 'signedIn' || account.status === 'signingOut';
  const busy = account.status !== 'signedOut' && account.status !== 'signedIn';

  return (
    <section aria-label="Акаунт">
      <p role="status">{statusText[account.status]}</p>
      {notice !== null && <p role="alert">{notice}</p>}
      <button type="button" disabled={busy} onClick={signedIn ? signOut : signIn}>
        {signedIn ? 'Вийти' : 'Увійти через Google'}
      </button>
    </section>
  );
}
