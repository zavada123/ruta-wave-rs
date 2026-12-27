import { useEffect, useState } from 'react';

import {
  afterSignIn,
  afterSignOut,
  afterStatus,
  unreachable,
  withoutNotice,
  type Account,
} from './account';
import { commands } from './bindings';
import { keepStored } from './useStored';

export interface AccountControls {
  readonly account: Account;
  readonly signIn: () => void;
  readonly signOut: () => void;
  readonly dismissNotice: () => void;
}

export function useAccount(): AccountControls {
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
    // Several places offer to sign in; only one Google window at a time.
    if (account.status !== 'signedOut') return;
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
    if (account.status !== 'signedIn') return;
    setAccount({ status: 'signingOut' });
    // The pages that were open were the account's; the other choices are the person's.
    const restore = keepStored(['navigation']);
    commands
      .signOut()
      .finally(restore)
      .then(
        (session) => {
          setAccount(afterSignOut(session));
        },
        () => {
          setAccount({ status: 'signedIn', notice: unreachable });
        },
      );
  }

  function dismissNotice(): void {
    setAccount(withoutNotice);
  }

  return { account, signIn, signOut, dismissNotice };
}
