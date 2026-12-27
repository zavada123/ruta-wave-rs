import { X } from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore, type ReactElement } from 'react';

import type { HistoryDay, HistoryEntry } from '../bindings';
import { songsDrag, type Drag } from '../drag/payload';
import { Row } from '../catalog/Row';
import { Empty, LoadError, Skeleton } from '../catalog/states';
import { SelectionBar } from '../selection/SelectionBar';
import { SelectionTip } from '../selection/SelectionTip';
import { songsOf } from '../selection/songs';
import { useListSelection, type ListSelection } from '../selection/useListSelection';
import type { HistoryStore } from './history';
import { t } from '../i18n';

/** One day's rows share the pick of the whole page: a place in it says which day and row. */
function entryKey(entry: HistoryEntry, day: string, index: number): string {
  return entry.removal ?? `${day}-${String(index)}-${entry.item.title}`;
}

function Day({
  day,
  selection,
  dragging,
  onRemove,
}: {
  readonly day: HistoryDay;
  readonly selection: ListSelection;
  readonly dragging: (entry: HistoryEntry, key: string) => Drag | null;
  readonly onRemove: (entries: readonly HistoryEntry[]) => void;
}): ReactElement {
  return (
    <section className="history-day" aria-label={day.title}>
      <h2>{day.title}</h2>
      <ul className="rows">
        {day.entries.map((entry, index) => {
          const key = entryKey(entry, day.title, index);
          const removable = (entry.removal ?? null) !== null;
          return (
            <Row
              key={key}
              item={entry.item}
              drag={() => dragging(entry, key)}
              density="detailed"
              menu={{
                place: 'historyRow',
                ...(removable && {
                  remove: () => {
                    onRemove([entry]);
                  },
                }),
              }}
              selection={{
                key,
                selected: selection.isPicked(key),
                current: selection.cursor === key,
                onSelect: (click) => {
                  selection.click(key, click);
                },
                ...(removable && {
                  onDelete: () => {
                    onRemove([entry]);
                  },
                }),
              }}
              action={
                removable ? (
                  <button
                    type="button"
                    className="icon row-action"
                    aria-label={t('Прибрати з історії')}
                    title={t('Прибрати з історії')}
                    onClick={() => {
                      onRemove([entry]);
                    }}
                  >
                    <X aria-hidden />
                  </button>
                ) : (
                  <span className="row-action" />
                )
              }
            />
          );
        })}
      </ul>
    </section>
  );
}

/** The songs listened to, by day. */
export function HistoryView({ store }: { readonly store: HistoryStore }): ReactElement {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const days = state.status === 'loaded' ? state.days : [];
  const rows = days.flatMap((day) =>
    day.entries.map((entry, index) => ({ entry, key: entryKey(entry, day.title, index) })),
  );
  /** The picked listens that can be taken out. */
  function taken(keys: readonly string[]): HistoryEntry[] {
    return rows.filter(({ key }) => keys.includes(key)).map(({ entry }) => entry);
  }
  function remove(entries: readonly HistoryEntry[]): void {
    store.remove(entries);
  }
  const list = useRef<HTMLDivElement>(null);
  const selection = useListSelection(
    list,
    rows.map(({ key }) => key),
    {
      remove: (keys) => {
        remove(taken(keys));
      },
    },
  );
  const picked = taken(selection.picked);
  /** A picked row takes the whole pick with it. */
  function dragging(entry: HistoryEntry, key: string): Drag | null {
    const entries = selection.isPicked(key) ? picked : [entry];
    return songsDrag(songsOf(entries.map(({ item }) => item)));
  }
  // Every visit shows what was played since the last one.
  useEffect(() => {
    store.refresh();
  }, [store]);
  return (
    <>
      <h1>{t('Історія')}</h1>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'failed' && (
        <LoadError
          title={t('Не вдалося завантажити історію')}
          reason={state.reason}
          onRetry={() => {
            store.refresh();
          }}
        />
      )}
      {state.status === 'loaded' && state.days.length === 0 && (
        <Empty title={t('Тут з’являться пісні, які ви слухаєте')} message={null} />
      )}
      {rows.length > 1 && <SelectionTip />}
      <div className="track-list history" ref={list}>
        <SelectionBar
          tracks={picked.map(({ item }) => item)}
          remove={
            picked.some(({ removal }) => (removal ?? null) !== null)
              ? {
                  help: t('Прибрати з історії'),
                  run: () => {
                    remove(picked);
                    selection.clear();
                  },
                }
              : undefined
          }
          onClear={selection.clear}
        />
        {days.map((day) => (
          <Day
            key={day.title}
            day={day}
            selection={selection}
            dragging={dragging}
            onRemove={remove}
          />
        ))}
      </div>
    </>
  );
}
