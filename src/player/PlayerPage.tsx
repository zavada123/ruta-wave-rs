import { ChevronDown, Pause, Play } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent, type ReactElement } from 'react';

import type { BrowseTarget } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { Empty, LoadError } from '../catalog/states';
import type { PlayerTab } from '../navigation';
import { usePlayer, usePlayerStore } from './context';
import { LyricsTab } from './LyricsTab';
import { PanelSkeleton } from './Panel';
import { RelatedTab } from './RelatedTab';
import { hasNoLyrics, useCurrentDetails, type CurrentDetails, type TrackStores } from './tracks';
import { UpNext } from './UpNext';
import { t } from '../i18n';

const tabs: readonly PlayerTab[] = ['upNext', 'lyrics', 'related'];

const titles: Readonly<Record<PlayerTab, string>> = {
  upNext: t('Черга'),
  lyrics: t('Текст'),
  related: t('Схоже'),
};

/** The large cover; a click plays or pauses. */
function Cover(): ReactElement {
  const store = usePlayerStore();
  const pending = usePlayer((snapshot) => snapshot.pending);
  const artwork = usePlayer((snapshot) => snapshot.view?.song?.artwork ?? null);
  const paused = usePlayer((snapshot) => snapshot.view?.paused !== false);
  const label = paused ? t('Відтворити') : t('Пауза');
  return (
    <div className="page-art">
      <button
        type="button"
        className="page-cover"
        aria-label={label}
        title={label}
        onClick={() => {
          store.command({ kind: 'toggle' });
        }}
      >
        <Artwork src={pending === null ? artwork : pending.artwork} round={false}>
          <span className="page-cover-mark">
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </span>
        </Artwork>
      </button>
    </div>
  );
}

/** A tab that needs what surrounds the track: it waits for that, or says why there is none. */
function Gated({
  tab,
  details,
  stores,
  karaoke,
}: {
  readonly tab: 'lyrics' | 'related';
  readonly details: CurrentDetails;
  readonly stores: TrackStores;
  readonly karaoke: boolean;
}): ReactElement {
  const { request, state } = details;
  if (request === null || state === null || state.status === 'loading') return <PanelSkeleton />;
  if (state.status === 'failed') {
    return (
      <LoadError
        title={
          tab === 'lyrics' ? t('Не вдалося завантажити текст') : t('Не вдалося завантажити схоже')
        }
        reason={state.reason}
        onRetry={() => {
          stores.details.reload(request);
        }}
      />
    );
  }
  const target: BrowseTarget | null =
    (tab === 'lyrics' ? state.data.lyrics : state.data.related) ?? null;
  if (target === null) {
    const title = tab === 'lyrics' ? t('Тексту пісні немає') : t('Для цього треку немає схожого');
    return <Empty title={title} message={null} />;
  }
  return tab === 'lyrics' ? (
    <LyricsTab target={target} stores={stores} karaoke={karaoke} />
  ) : (
    <RelatedTab target={target} stores={stores} />
  );
}

function Tabs({
  tab,
  unavailable,
  onTab,
}: {
  readonly tab: PlayerTab;
  /** A tab there is nothing behind. */
  readonly unavailable: PlayerTab | null;
  readonly onTab: (tab: PlayerTab) => void;
}): ReactElement {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.ctrlKey || event.altKey) return;
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const usable = tabs.filter((each) => each !== unavailable);
    const next = usable[(usable.indexOf(tab) + step + usable.length) % usable.length];
    if (next === undefined) return;
    onTab(next);
    event.currentTarget.querySelector<HTMLElement>(`#player-tab-${next}`)?.focus();
  }
  return (
    <div
      className="tabs"
      role="tablist"
      aria-label={t('Вкладки сторінки програвача')}
      onKeyDown={onKeyDown}
    >
      {tabs.map((each) => (
        <button
          key={each}
          id={`player-tab-${each}`}
          type="button"
          role="tab"
          aria-selected={each === tab}
          aria-controls="player-panel"
          tabIndex={each === tab ? 0 : -1}
          disabled={each === unavailable}
          onClick={() => {
            onTab(each);
          }}
        >
          {titles[each]}
        </button>
      ))}
    </div>
  );
}

interface Props {
  readonly open: boolean;
  readonly tab: PlayerTab;
  readonly stores: TrackStores;
  /** Whether the words of a song light up one by one. */
  readonly karaoke: boolean;
  readonly onTab: (tab: PlayerTab) => void;
  readonly onClose: () => void;
}

/** The page of what plays, which slides up over the content. */
export function PlayerPage({
  open,
  tab,
  stores,
  karaoke,
  onTab,
  onClose,
}: Props): ReactElement | null {
  const shown = usePlayer(
    (snapshot) => snapshot.pending !== null || (snapshot.view?.song ?? null) !== null,
  );
  const details = useCurrentDetails(stores);
  // What the page holds stays until it has slid away.
  const [filled, setFilled] = useState(open);
  if (open && !filled) setFilled(true);

  useEffect(() => {
    if (!open) return;
    // With nothing to show there is no page.
    if (!shown) {
      onClose();
      return;
    }
    function onKey(event: globalThis.KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A dialog over the page closes first.
      if (document.querySelector('dialog[open]') !== null) return;
      // Esc belongs first to a text field.
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [open, shown, onClose]);

  if (!shown) return null;
  return (
    <section
      className="player-page"
      aria-label={t('Сторінка програвача')}
      data-open={open}
      inert={!open}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && !open) setFilled(false);
      }}
    >
      {(open || filled) && (
        <>
          <button
            type="button"
            className="icon page-close"
            aria-label={t('Закрити сторінку програвача')}
            title={t('Закрити сторінку програвача')}
            onClick={onClose}
          >
            <ChevronDown aria-hidden />
          </button>
          <Cover />
          <div className="page-panel">
            <Tabs
              tab={tab}
              unavailable={hasNoLyrics(details.state) ? 'lyrics' : null}
              onTab={onTab}
            />
            <div
              className="page-panel-body"
              role="tabpanel"
              id="player-panel"
              aria-labelledby={`player-tab-${tab}`}
            >
              {tab === 'upNext' ? (
                <UpNext state={details.state} />
              ) : (
                <Gated key={tab} tab={tab} details={details} stores={stores} karaoke={karaoke} />
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
