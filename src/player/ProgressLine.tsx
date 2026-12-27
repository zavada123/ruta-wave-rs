import { useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';

import { usePlayer, usePlayerStore } from './context';
import { formatTime } from './items';
import { t } from '../i18n';

/** How far an arrow key jumps. */
const STEP = 10_000;

function fractionAt(event: PointerEvent<HTMLDivElement>): number {
  const box = event.currentTarget.getBoundingClientRect();
  return box.width === 0 ? 0 : Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
}

/** The line on top of the bar: where the track is, and a way to move in it. */
export function ProgressLine(): ReactElement {
  const store = usePlayerStore();
  const elapsed = usePlayer((snapshot) => snapshot.view?.elapsedMs ?? 0);
  const duration = usePlayer((snapshot) =>
    snapshot.pending === null ? (snapshot.view?.song?.durationMs ?? 0) : 0,
  );
  const ad = usePlayer((snapshot) => snapshot.view?.ad === true);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const enabled = duration > 0 && !ad;
  const played = duration > 0 ? Math.min(elapsed / duration, 1) : 0;
  const fraction = drag ?? played;

  function seek(ms: number): void {
    store.command({ kind: 'seekTo', ms: Math.round(Math.min(Math.max(ms, 0), duration)) });
  }

  function onKey(event: KeyboardEvent): void {
    if (!enabled || event.ctrlKey || event.altKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    store.command({ kind: 'seekBy', ms: event.key === 'ArrowLeft' ? -STEP : STEP });
  }

  return (
    <div
      className="progress"
      role="slider"
      tabIndex={enabled ? 0 : -1}
      aria-label={t('Позиція відтворення')}
      aria-disabled={!enabled}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration / 1000)}
      aria-valuenow={Math.round(Math.min(elapsed, duration) / 1000)}
      aria-valuetext={t('{elapsed} з {duration}', {
        elapsed: formatTime(elapsed),
        duration: formatTime(duration),
      })}
      data-dragging={drag !== null}
      onKeyDown={onKey}
      onPointerDown={(event) => {
        if (!enabled || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag(fractionAt(event));
      }}
      onPointerMove={(event) => {
        if (!enabled) return;
        const at = fractionAt(event);
        setHover(at);
        if (drag !== null) setDrag(at);
      }}
      onPointerUp={(event) => {
        if (drag === null) return;
        setDrag(null);
        if (enabled) seek(fractionAt(event) * duration);
      }}
      onPointerCancel={() => {
        setDrag(null);
      }}
      onPointerLeave={() => {
        setHover(null);
      }}
    >
      <span className="progress-track">
        <span className="progress-played" style={{ width: `${String(fraction * 100)}%` }} />
      </span>
      {enabled && <span className="progress-knob" style={{ left: `${String(fraction * 100)}%` }} />}
      {enabled && hover !== null && (
        <span className="progress-time" style={{ left: `${String(hover * 100)}%` }}>
          {formatTime(hover * duration)}
        </span>
      )}
    </div>
  );
}
