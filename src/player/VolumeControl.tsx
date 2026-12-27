import { Volume, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type ReactElement } from 'react';

import { usePlayer, usePlayerStore } from './context';
import { t } from '../i18n';

/** One notch of the wheel, in percent. */
export const VOLUME_STEP = 5;

function iconOf(level: number): ReactElement {
  if (level === 0) return <VolumeX aria-hidden />;
  if (level < 34) return <Volume aria-hidden />;
  return level < 67 ? <Volume1 aria-hidden /> : <Volume2 aria-hidden />;
}

export function VolumeControl(): ReactElement {
  const store = usePlayerStore();
  const volume = usePlayer((snapshot) => snapshot.view?.volume ?? 100);
  const muted = usePlayer((snapshot) => snapshot.view?.muted === true);
  const level = muted ? 0 : volume;
  // The filled part of the track, as a custom property the stylesheet reads.
  const filled: CSSProperties & Readonly<Record<'--level', string>> = {
    '--level': `${String(level)}%`,
  };
  const box = useRef<HTMLDivElement>(null);

  // React's own wheel listener cannot stop the page from scrolling, so this one is added by hand.
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    function onWheel(event: WheelEvent): void {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const view = store.snapshot().view;
      const now = view?.muted === true ? 0 : (view?.volume ?? 100);
      const next = now + (event.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP);
      store.command({ kind: 'setVolume', level: Math.min(Math.max(next, 0), 100) });
    }
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
    };
  }, [store]);

  return (
    <div className="volume" ref={box}>
      <input
        type="range"
        className="volume-slider"
        aria-label={t('Гучність')}
        min={0}
        max={100}
        value={level}
        style={filled}
        onChange={(event) => {
          store.command({ kind: 'setVolume', level: event.currentTarget.valueAsNumber });
        }}
      />
      <button
        type="button"
        className="icon"
        aria-label={muted ? t('Увімкнути звук') : t('Вимкнути звук')}
        title={muted ? t('Увімкнути звук') : t('Вимкнути звук')}
        onClick={() => {
          store.command({ kind: 'toggleMute' });
        }}
      >
        {iconOf(level)}
      </button>
    </div>
  );
}
