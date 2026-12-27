import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Channel } from '@tauri-apps/api/core';

import {
  afterSignIn,
  afterSignOut,
  afterStatus,
  unreachable,
  withoutNotice,
  type Account,
} from './account';
import { commands } from './bindings';
import { t } from './i18n';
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

  /** The site refuses the sign-in: it is cleared away and asked for anew, once. */
  const expiring = useRef(false);
  const renew = useEffectEvent(() => {
    if (expiring.current || account.status !== 'signedIn') return;
    expiring.current = true;
    const expired = t('Ваш сеанс завершився. Увійдіть знову.');
    setAccount({ status: 'signingOut' });
    const restore = keepStored(['navigation']);
    commands
      .signOut()
      .finally(restore)
      .then(async (session) => {
        if (session.kind !== 'signedOut') {
          setAccount(afterSignOut(session));
          return;
        }
        setAccount({ status: 'signingIn' });
        const reply = afterSignIn(await commands.signIn());
        // Whoever closes the window is told why it came up.
        setAccount(
          reply.status === 'signedOut' && reply.notice === null
            ? { status: 'signedOut', notice: expired }
            : reply,
        );
      })
      .catch(() => {
        setAccount({ status: 'signedOut', notice: expired });
      })
      .finally(() => {
        expiring.current = false;
      });
  });

  useEffect(() => {
    const expired = new Channel<null>(() => {
      renew();
    });
    commands.expirySubscribe(expired).catch(() => {
      // Only a page on its way out cannot ask.
    });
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
