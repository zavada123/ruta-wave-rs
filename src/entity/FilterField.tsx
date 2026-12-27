import type { ReactElement } from 'react';
import { t } from '../i18n';

/** Narrows the list on the page to what answers the text. */
export function FilterField({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}): ReactElement {
  return (
    <input
      type="search"
      className="filter"
      placeholder={t('Фільтр')}
      aria-label={t('Фільтр')}
      autoComplete="off"
      spellCheck={false}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || value === '') return;
        event.stopPropagation();
        onChange('');
      }}
    />
  );
}
