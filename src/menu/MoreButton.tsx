import { Ellipsis } from 'lucide-react';
import type { ReactElement } from 'react';

import type { MenuSubject } from './actions';
import { useItemMenu } from './context';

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
      aria-label="Інші дії"
      title="Інші дії"
      aria-haspopup="menu"
      onClick={(event) => {
        const button = event.currentTarget.getBoundingClientRect();
        open(subject, {
          x: button.right,
          y: button.bottom + 4,
          above: button.top - 4,
          alignRight: true,
          // A click made with Enter or space counts no presses of the mouse.
          byKeyboard: event.detail === 0,
          opener: event.currentTarget,
        });
      }}
    >
      <Ellipsis aria-hidden />
    </button>
  );
}
