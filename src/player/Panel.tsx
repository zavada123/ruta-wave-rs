import type { ReactElement } from 'react';

/** Lines where the content of a tab is about to appear. */
export function PanelSkeleton(): ReactElement {
  return (
    <div className="panel-bones" role="status" aria-label="Завантаження">
      {[80, 60, 90, 50, 70, 40].map((width) => (
        <span key={width} className="bone" style={{ width: `${String(width)}%` }} aria-hidden />
      ))}
    </div>
  );
}
