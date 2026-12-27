import { useLayoutEffect, useRef, type ReactElement } from 'react';
import { t } from '../i18n';

/** Asks before something that takes work to get back, or cannot be got back at all. */
export function ConfirmDialog({
  title,
  message,
  confirm,
  onConfirm,
  onClose,
}: {
  readonly title: string;
  readonly message: string;
  /** What the button that goes ahead says. */
  readonly confirm: string;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Enter by habit then changes nothing.
    cancel.current?.focus();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      className="dialog"
      ref={dialog}
      aria-labelledby="confirm-heading"
      aria-describedby="confirm-message"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
      }}
    >
      <h2 id="confirm-heading">{title}</h2>
      <p id="confirm-message">{message}</p>
      <div className="dialog-actions">
        <button type="button" className="pill" ref={cancel} onClick={onClose}>
          {t('Скасувати')}
        </button>
        <button type="button" className="pill danger" onClick={onConfirm}>
          {confirm}
        </button>
      </div>
    </dialog>
  );
}
