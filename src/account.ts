import type { Session, SignInReply } from './bindings';
import { t } from './i18n';

/** What the interface knows about the Google session, one state at a time. */
export type Account =
  | { readonly status: 'checking' }
  | { readonly status: 'signedOut'; readonly notice: string | null }
  | { readonly status: 'signingIn' }
  | { readonly status: 'signedIn'; readonly notice: string | null }
  | { readonly status: 'signingOut' };

export const unreachable = t('Інтерфейс не може зв’язатися з програмою.');

export function hasSession(account: Account): boolean {
  return account.status === 'signedIn' || account.status === 'signingOut';
}

export function noticeOf(account: Account): string | null {
  return account.status === 'signedOut' || account.status === 'signedIn' ? account.notice : null;
}

export function withoutNotice(account: Account): Account {
  return account.status === 'signedOut' || account.status === 'signedIn'
    ? { status: account.status, notice: null }
    : account;
}

export function afterStatus(session: Session): Account {
  switch (session.kind) {
    case 'signedIn':
      return { status: 'signedIn', notice: null };
    case 'signedOut':
      return { status: 'signedOut', notice: null };
    case 'failed':
      return { status: 'signedOut', notice: session.message };
  }
}

export function afterSignIn(reply: SignInReply): Account {
  switch (reply.kind) {
    case 'signedIn':
      return { status: 'signedIn', notice: null };
    case 'cancelled':
      return { status: 'signedOut', notice: null };
    case 'rejected':
      return { status: 'signedOut', notice: t('Google відхилив вхід у вікні програми.') };
    case 'alreadyOpen':
      return { status: 'signedOut', notice: t('Вікно входу вже відкрите.') };
    case 'failed':
      return { status: 'signedOut', notice: reply.message };
  }
}

export function afterSignOut(session: Session): Account {
  // A failed sign-out leaves the session in place.
  return session.kind === 'failed'
    ? { status: 'signedIn', notice: session.message }
    : afterStatus(session);
}
