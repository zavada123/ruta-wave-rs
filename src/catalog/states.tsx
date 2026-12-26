import { useEffect, useState, type ReactElement } from 'react';

import type { Failure } from '../bindings';

const reasons: Readonly<Record<Failure, string>> = {
  network: 'Перевірте з’єднання та спробуйте ще раз.',
  unavailable: 'Ця сторінка недоступна.',
  sessionEnded: 'Сеанс Google завершився. Вийдіть і увійдіть знову.',
  unexpected: 'YouTube Music відповів не так, як очікувалося.',
};

/** Shapes where the content is about to appear. */
export function Skeleton(): ReactElement {
  return (
    <div className="skeleton" role="status" aria-label="Завантаження">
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

export function LoadError({
  title,
  reason,
  onRetry,
}: {
  readonly title: string;
  readonly reason: Failure;
  readonly onRetry: () => void;
}): ReactElement {
  return (
    <div className="guest" role="alert">
      <h2>{title}</h2>
      <p>{reasons[reason]}</p>
      <button type="button" className="pill prominent" onClick={onRetry}>
        Повторити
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
  if (state === 'failed') {
    return (
      <p className="more-footer">
        Не вдалося завантажити більше
        <button type="button" className="pill" onClick={onMore}>
          Повторити
        </button>
      </p>
    );
  }
  return (
    <div className="more-footer" ref={setElement}>
      {state === 'loading' && <span className="spinner" role="status" aria-label="Завантаження" />}
    </div>
  );
}
