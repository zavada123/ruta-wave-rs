import { Check, UserPlus } from 'lucide-react';
import { useSyncExternalStore, type ReactElement } from 'react';

import type { Subscription } from '../bindings';
import { usePlaylistPrompts } from '../playlists/context';
import { t } from '../i18n';

/** Follows an artist, or stops. */
export function FollowButton({
  subscription,
}: {
  readonly subscription: Subscription;
}): ReactElement {
  const { follow, follows } = usePlaylistPrompts();
  const chosen = useSyncExternalStore(follows.subscribe, follows.snapshot);
  const followed = chosen.get(subscription.channelId) ?? subscription.subscribed;
  return (
    <button
      type="button"
      className={followed ? 'pill prominent keep' : 'pill keep'}
      onClick={() => {
        follow(subscription.channelId, !followed);
      }}
    >
      {followed ? <Check aria-hidden /> : <UserPlus aria-hidden />}
      {followed ? t('Ви підписані') : t('Підписатися')}
    </button>
  );
}
