import { ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react';
import { useState, type ReactElement } from 'react';

import type { Rating } from '../bindings';
import { usePlayerStore } from './context';
import { signInToRate, toggled, useCurrentRating } from './rating';
import type { TrackStores } from './tracks';
import { t } from '../i18n';

const buttons: readonly {
  readonly rating: Rating;
  readonly label: string;
  readonly Icon: LucideIcon;
}[] = [
  { rating: 'like', label: t('Подобається'), Icon: ThumbsUp },
  { rating: 'dislike', label: t('Не подобається'), Icon: ThumbsDown },
];

interface Props {
  readonly stores: TrackStores;
  readonly signedIn: boolean;
  readonly showDislike: boolean;
  readonly onSignIn: () => void;
}

/** Like and dislike for the track that plays. */
export function RatingButtons({ stores, signedIn, showDislike, onSignIn }: Props): ReactElement {
  const { ratings } = usePlayerStore();
  const { videoId, rating } = useCurrentRating(stores);
  const [asked, setAsked] = useState<Rating>('like');
  return (
    <div className="ratings">
      {buttons.slice(0, showDislike ? buttons.length : 1).map(({ rating: each, label, Icon }) => (
        <button
          key={each}
          type="button"
          className="icon"
          aria-label={label}
          title={label}
          aria-pressed={signedIn ? rating === each : undefined}
          disabled={videoId === null}
          popoverTarget={signedIn ? undefined : 'rating-prompt'}
          onClick={() => {
            if (!signedIn) setAsked(each);
            else if (videoId !== null) ratings.rate(videoId, toggled(rating, each));
          }}
        >
          <Icon className={rating === each && signedIn ? 'solid' : undefined} aria-hidden />
        </button>
      ))}
      {!signedIn && (
        <div id="rating-prompt" className="menu menu-prompt" popover="auto">
          <p>{signInToRate(asked)}</p>
          <button
            type="button"
            className="pill prominent"
            popoverTarget="rating-prompt"
            popoverTargetAction="hide"
            onClick={onSignIn}
          >
            {t('Увійти')}
          </button>
        </div>
      )}
    </div>
  );
}
