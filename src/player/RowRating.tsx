import { ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react';
import { useSyncExternalStore, type ReactElement } from 'react';

import type { Rating } from '../bindings';
import { useAccountGate } from '../menu/context';
import { usePlayerStore } from './context';
import { signInToRate, toggled } from './rating';
import { t } from '../i18n';

const buttons: readonly {
  readonly rating: Rating;
  readonly label: string;
  readonly Icon: LucideIcon;
}[] = [
  { rating: 'like', label: t('Подобається'), Icon: ThumbsUp },
  { rating: 'dislike', label: t('Не подобається'), Icon: ThumbsDown },
];

/** A track of a list: what was chosen since the list came, or else what the list said. */
interface Rated {
  readonly videoId: string;
  readonly told: Rating | null;
}

function useRowRating({ videoId, told }: Rated): Rating {
  const { ratings } = usePlayerStore();
  const chosen = useSyncExternalStore(ratings.subscribe, () => ratings.get(videoId));
  return chosen ?? told ?? 'indifferent';
}

/** Shows that a track is liked without pointing at its row. */
export function LikedMark(track: Rated): ReactElement {
  const { signedIn } = useAccountGate();
  const rating = useRowRating(track);
  return (
    <span className="liked-mark" aria-hidden>
      {signedIn && rating === 'like' && <ThumbsUp className="solid" />}
    </span>
  );
}

/** Like and dislike on a row, shown as it is pointed at. */
export function RowRating({ title, ...track }: Rated & { readonly title: string }): ReactElement {
  const { ratings } = usePlayerStore();
  const { signedIn, ask } = useAccountGate();
  const rating = useRowRating(track);
  return (
    <>
      {buttons.map(({ rating: each, label, Icon }) => {
        const pressed = signedIn && rating === each;
        return (
          <button
            key={each}
            type="button"
            className="icon row-rate"
            aria-label={`${label}: ${title}`}
            title={label}
            aria-pressed={signedIn ? pressed : undefined}
            onClick={() => {
              if (!signedIn) ask(signInToRate(each));
              else ratings.rate(track.videoId, toggled(rating, each));
            }}
          >
            <Icon className={pressed ? 'solid' : undefined} aria-hidden />
          </button>
        );
      })}
    </>
  );
}
