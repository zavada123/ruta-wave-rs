import type { ReactElement } from 'react';
import { t } from '../i18n';

/** Lines where the content of a tab is about to appear. */
export function PanelSkeleton(): ReactElement {
  return (
    <div className="panel-bones" role="status" aria-label={t('Завантаження')}>
      {[80, 60, 90, 50, 70, 40].map((width) => (
        <span key={width} className="bone" style={{ width: `${String(width)}%` }} aria-hidden />
      ))}
    </div>
  );
}
