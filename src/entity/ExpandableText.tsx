import { useState, type ReactElement } from 'react';
import { t } from '../i18n';

/** Longer texts are cut to three lines, with a button for the rest. */
const short = 150;

export function ExpandableText({ text }: { readonly text: string }): ReactElement {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="expandable">
      <p data-expanded={expanded}>{text}</p>
      {text.length > short && (
        <button
          type="button"
          className="text-button"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {expanded ? t('Менше') : t('Більше')}
        </button>
      )}
    </div>
  );
}
