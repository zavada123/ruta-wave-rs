import { useLayoutEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';

import type { PlaylistDraft, Privacy } from '../bindings';

/** Longest title; Rust has the same limit. */
const MOST = 150;
/** From how long a title the count is shown. */
const COUNTED = MOST - 20;

const privacies: readonly { readonly value: Privacy; readonly label: string }[] = [
  { value: 'public', label: 'Відкритий' },
  { value: 'unlisted', label: 'За посиланням' },
  { value: 'private', label: 'Приватний' },
];

/** Asks what a new playlist is to be called. */
export function NewPlaylistDialog({
  videoIds,
  busy,
  onCreate,
  onClose,
}: {
  /** The tracks it starts with. */
  readonly videoIds: readonly string[];
  /** One is being made already. */
  readonly busy: boolean;
  readonly onCreate: (draft: PlaylistDraft) => void;
  readonly onClose: () => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [privacy, setPrivacy] = useState<Privacy>('private');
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
    if (valid && !busy) onCreate({ title, description, privacy, videoIds: [...videoIds] });
  }

  return (
    <dialog
      className="dialog"
      ref={dialog}
      aria-labelledby="new-playlist-heading"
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
        <h2 id="new-playlist-heading">Новий плейлист</h2>
        <label>
          Назва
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
              {length > MOST ? `Назва може містити до ${String(MOST)} символів.` : ''}
            </span>
            <span>
              {length}/{MOST}
            </span>
          </p>
        )}
        <label>
          Опис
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
        <label>
          Доступ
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
        <div className="dialog-actions">
          <button type="button" className="pill" onClick={onClose}>
            Скасувати
          </button>
          <button type="submit" className="pill prominent" disabled={!valid || busy}>
            Створити
          </button>
        </div>
      </form>
    </dialog>
  );
}
