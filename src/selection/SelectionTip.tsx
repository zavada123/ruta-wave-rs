import { X } from 'lucide-react';
import type { ReactElement } from 'react';

import { useStored } from '../useStored';
import { t } from '../i18n';

/** Says once that several tracks can be picked and dragged; closing it is remembered. */
export function SelectionTip(): ReactElement | null {
  const [closed, close] = useStored('selectionTip', (value) => value === 'closed');
  if (closed !== null) return null;
  return (
    <div className="selection-tip" role="note">
      <p>{t('Виберіть кілька треків через Ctrl або Shift і перетягніть їх на плейлист')}</p>
      <button
        type="button"
        className="icon"
        aria-label={t('Закрити підказку')}
        title={t('Закрити підказку')}
        onClick={() => {
          close('closed');
        }}
      >
        <X aria-hidden />
      </button>
    </div>
  );
}
