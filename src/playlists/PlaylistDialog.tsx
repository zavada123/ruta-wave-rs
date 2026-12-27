import { useLayoutEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';

import type { Privacy } from '../bindings';
import { t } from '../i18n';

/** Longest title; Rust has the same limit. */
const MOST = 150;
/** From how long a title the count is shown. */
const COUNTED = MOST - 20;

const privacies: readonly { readonly value: Privacy; readonly label: string }[] = [
  { value: 'public', label: t('Відкритий') },
  { value: 'unlisted', label: t('За посиланням') },
  { value: 'private', label: t('Приватний') },
];

/** What a playlist is called, says and who sees it; `null` where the site does not tell. */
export interface Details {
  readonly title: string;
  readonly description: string;
  readonly privacy: Privacy | null;
}

/** Asks what a playlist is to be called: a new one, or one that is there already. */
export function PlaylistDialog({
  heading,
  confirm,
  initial,
  busy,
  onSubmit,
  onClose,
}: {
  readonly heading: string;
  /** What the button that goes ahead says. */
  readonly confirm: string;
  readonly initial: Details;
  /** It is being saved already. */
  readonly busy: boolean;
  readonly onSubmit: (details: Details) => void;
  readonly onClose: () => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [privacy, setPrivacy] = useState(initial.privacy);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);

  // Counted in characters, as Rust counts them.
  const length = Array.from(title.trim()).length;
  const valid = length >= 1 && length <= MOST;

  function submit(event: SyntheticEvent): void {
    event.preventDefault();
    if (valid && !busy) onSubmit({ title, description, privacy });
  }

  return (
    <dialog
      className="dialog"
      ref={dialog}
      aria-labelledby="playlist-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        // Nothing behind a dialog listens to the keys typed in it.
        event.stopPropagation();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="playlist-heading">{heading}</h2>
        <label>
          {t('Назва')}
          <input
            className="field"
            value={title}
            aria-invalid={length > MOST}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </label>
        {length >= COUNTED && (
          <p className="field-hint">
            <span role="status">
              {length > MOST ? t('Назва може містити до {most} символів.', { most: MOST }) : ''}
            </span>
            <span>
              {length}/{MOST}
            </span>
          </p>
        )}
        <label>
          {t('Опис')}
          <textarea
            className="field"
            rows={3}
            maxLength={5000}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </label>
        {privacy !== null && (
          <label>
            {t('Доступ')}
            <select
              className="field"
              value={privacy}
              onChange={(event) => {
                const chosen = privacies.find(({ value }) => value === event.target.value);
                if (chosen !== undefined) setPrivacy(chosen.value);
              }}
            >
              {privacies.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="pill" onClick={onClose}>
            {t('Скасувати')}
          </button>
          <button type="submit" className="pill prominent" disabled={!valid || busy}>
            {confirm}
          </button>
        </div>
      </form>
    </dialog>
  );
}
