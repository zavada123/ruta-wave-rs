import { Ellipsis } from 'lucide-react';
import type { ReactElement } from 'react';

import type { MenuSubject } from './actions';
import { useItemMenu } from './context';
import { anchorUnder } from './place';
import { t } from '../i18n';

/** The "⋯" button: the same menu as the right button, under the button itself. */
export function MoreButton({
  subject,
  className,
}: {
  readonly subject: MenuSubject;
  readonly className?: string;
}): ReactElement {
  const open = useItemMenu();
  return (
    <button
      type="button"
      className={className === undefined ? 'icon more' : `icon more ${className}`}
      aria-label={t('Більше дій')}
      title={t('Більше дій')}
      aria-haspopup="menu"
      onClick={(event) => {
        // A click made with Enter or space counts no presses of the mouse.
        open(subject, anchorUnder(event.currentTarget, event.detail === 0));
      }}
    >
      <Ellipsis aria-hidden />
    </button>
  );
}
