import { useEffect, useState, type ReactElement } from 'react';

import type { Failure } from '../bindings';
import { useOnReconnect } from '../shell/online';
import { t } from '../i18n';

const reasons: Readonly<Record<Failure, string>> = {
  network: t('Перевірте з’єднання та спробуйте ще раз.'),
  unavailable: t('Ця сторінка недоступна.'),
  sessionEnded: t('Сеанс Google завершився. Вийдіть і увійдіть знову.'),
  rateLimited: t('YouTube Music обмежує запити. Спробуйте пізніше.'),
  unexpected: t('YouTube Music відповів не так, як очікувалося.'),
};

/** Shapes where the content is about to appear. */
export function Skeleton(): ReactElement {
  return (
    <div className="skeleton" role="status" aria-label={t('Завантаження')}>
      {[0, 1].map((shelf) => (
        <div key={shelf} aria-hidden>
          <span className="bone bone-title" />
          <span className="bone-row">
            {[0, 1, 2, 3, 4].map((card) => (
              <span key={card} className="bone bone-card" />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Shapes for one part of a page that has others. */
export function SectionSkeleton({ shape }: { readonly shape: 'cards' | 'rows' }): ReactElement {
  return (
    <div className="section-bones" role="status" aria-label={t('Завантаження')}>
      {shape === 'cards' ? (
        <span className="bone-row" aria-hidden>
          {[0, 1, 2, 3, 4].map((card) => (
            <span key={card} className="bone bone-card" />
          ))}
        </span>
      ) : (
        [0, 1, 2, 3].map((row) => <span key={row} className="bone bone-line" aria-hidden />)
      )}
    </div>
  );
}

/** A part that did not come, said where it would have been. */
export function InlineError({ onRetry }: { readonly onRetry: () => void }): ReactElement {
  useOnReconnect(onRetry);
  return (
    <p className="more-footer">
      {t('Не вдалося завантажити більше')}
      <button type="button" className="pill" onClick={onRetry}>
        {t('Повторити')}
      </button>
    </p>
  );
}

export function LoadError({
  title,
  reason,
  onRetry,
}: {
  readonly title: string;
  readonly reason: Failure;
  readonly onRetry: () => void;
}): ReactElement {
  useOnReconnect(onRetry);
  return (
    <div className="guest" role="alert">
      <h2>{title}</h2>
      <p>{reasons[reason]}</p>
      <button type="button" className="pill prominent" onClick={onRetry}>
        {t('Повторити')}
      </button>
    </div>
  );
}

export function Empty({
  title,
  message,
}: {
  readonly title: string;
  readonly message: string | null;
}): ReactElement {
  return (
    <div className="guest">
      <h2>{title}</h2>
      {message !== null && <p>{message}</p>}
    </div>
  );
}

/** How close to the bottom, in pixels, the next part is asked for. */
const early = 600;

/** The end of a list: asks for the next part as it comes into view. */
export function MoreFooter({
  next,
  state,
  onMore,
}: {
  readonly next: string | null;
  readonly state: 'idle' | 'loading' | 'failed';
  readonly onMore: () => void;
}): ReactElement | null {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const waiting = next !== null && state === 'idle';
  useEffect(() => {
    if (element === null || !waiting) return;
    // A new observer reports at once, so a part that did not fill the screen asks again.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onMore();
      },
      { root: element.closest('.content'), rootMargin: `${String(early)}px` },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [element, waiting, onMore]);

  if (next === null) return null;
  if (state === 'failed') return <InlineError onRetry={onMore} />;
  return (
    <div className="more-footer" ref={setElement}>
      {state === 'loading' && (
        <span className="spinner" role="status" aria-label={t('Завантаження')} />
      )}
    </div>
  );
}
