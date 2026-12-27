import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactElement } from 'react';

import type { Arrows } from './useScroller';
import { t } from '../i18n';

export function ScrollArrows({ arrows }: { readonly arrows: Arrows }): ReactElement | null {
  if (!arrows.overflows) return null;
  return (
    <span className="arrows">
      <button
        type="button"
        className="icon arrow"
        aria-label={t('Прокрутити вліво')}
        disabled={arrows.atStart}
        onClick={() => {
          arrows.scroll(-1);
        }}
      >
        <ChevronLeft aria-hidden />
      </button>
      <button
        type="button"
        className="icon arrow"
        aria-label={t('Прокрутити вправо')}
        disabled={arrows.atEnd}
        onClick={() => {
          arrows.scroll(1);
        }}
      >
        <ChevronRight aria-hidden />
      </button>
    </span>
  );
}
