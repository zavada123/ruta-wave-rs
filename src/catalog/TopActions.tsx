import type { ReactElement } from 'react';

import type { Item, Subscription } from '../bindings';
import { FollowButton } from '../entity/FollowButton';
import { playOf, radioOf, shuffleOf } from '../menu/requests';
import { useStartFound } from '../player/useStartFound';
import { pageOf } from './items';
import { useOpen } from './open';
import { t } from '../i18n';

function Pill({
  label,
  main = false,
  onClick,
}: {
  readonly label: string;
  readonly main?: boolean;
  readonly onClick: () => void;
}): ReactElement {
  return (
    <button type="button" className={main ? 'pill prominent' : 'pill'} onClick={onClick}>
      {label}
    </button>
  );
}

/** The buttons of the best match, which follow from what it is. */
export function TopActions({
  item,
  subscription,
}: {
  readonly item: Item;
  readonly subscription: Subscription | null;
}): ReactElement | null {
  const start = useStartFound();
  const open = useOpen();
  const { kind } = item.target;
  const page = pageOf(item);
  if (kind === 'link' || (!item.available && page === null)) return null;

  const play = (
    <Pill
      label={t('Відтворити')}
      main
      onClick={() => {
        start(item, playOf(item));
      }}
    />
  );
  const shuffle = (main: boolean): ReactElement => (
    <Pill
      label={t('Перемішати')}
      main={main}
      onClick={() => {
        start(item, shuffleOf(item));
      }}
    />
  );
  const radio = (
    <Pill
      label={t('Радіо')}
      onClick={() => {
        start(item, radioOf(item));
      }}
    />
  );

  return (
    <div className="top-actions">
      {kind === 'song' && (
        <>
          {play}
          {radio}
        </>
      )}
      {(kind === 'album' || kind === 'playlist') && (
        <>
          {play}
          {shuffle(false)}
        </>
      )}
      {kind === 'artist' && (
        <>
          {shuffle(true)}
          {radio}
          {subscription !== null && <FollowButton subscription={subscription} />}
        </>
      )}
      {kind === 'podcast' && (
        <>
          {play}
          {page !== null && (
            <Pill
              label={t('Відкрити')}
              onClick={() => {
                open(page, item.title);
              }}
            />
          )}
        </>
      )}
      {kind === 'episode' && play}
    </div>
  );
}
