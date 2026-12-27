import { useEffect, useRef, type ReactElement } from 'react';
import { t } from '../i18n';

/** The sign-in offer of an action that needs an account. */
export function AccountPrompt({
  reason,
  onSignIn,
  onClose,
}: {
  readonly reason: string;
  readonly onSignIn: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const prompt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    prompt.current?.showPopover();
  }, []);
  return (
    <div
      className="menu menu-prompt"
      popover="auto"
      ref={prompt}
      onToggle={(event) => {
        if (event.newState === 'closed') onClose();
      }}
    >
      <p>{reason}</p>
      <button
        type="button"
        className="pill prominent"
        onClick={() => {
          onClose();
          onSignIn();
        }}
      >
        {t('Увійти')}
      </button>
    </div>
  );
}
