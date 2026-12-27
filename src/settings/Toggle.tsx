import type { ReactElement } from 'react';

import type { Settings } from '../bindings';

export type Change = (change: Partial<Settings>) => void;

/** What each tab of the window is given. */
export interface PanelProps {
  readonly settings: Settings;
  readonly onChange: Change;
}

/** A choice that is on or off. */
export function Toggle({
  title,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactElement {
  return (
    <label className="setting">
      <span>
        {title}
        {hint !== undefined && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
    </label>
  );
}
