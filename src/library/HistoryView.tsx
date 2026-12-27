import { X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';

import type { HistoryDay, HistoryEntry } from '../bindings';
import { Row } from '../catalog/Row';
import { Empty, LoadError, Skeleton } from '../catalog/states';
import type { HistoryStore } from './history';

function entryKey(entry: HistoryEntry, index: number): string {
  return entry.removal ?? `${String(index)}-${entry.item.title}`;
}

function Day({
  day,
  selected,
  onSelect,
  onRemove,
}: {
  readonly day: HistoryDay;
  readonly selected: string | null;
  readonly onSelect: (key: string) => void;
  readonly onRemove: (entry: HistoryEntry) => void;
}): ReactElement {
  return (
    <section className="history-day" aria-label={day.title}>
      <h2>{day.title}</h2>
      <ul className="rows">
        {day.entries.map((entry, index) => {
          const key = entryKey(entry, index);
          const removable = (entry.removal ?? null) !== null;
          return (
            <Row
              key={key}
              item={entry.item}
              density="detailed"
              menu={{
                place: 'historyRow',
                ...(removable && {
                  remove: () => {
                    onRemove(entry);
                  },
                }),
              }}
              selection={{
                selected: selected === key,
                onSelect: () => {
                  onSelect(key);
                },
                ...(removable && {
                  onDelete: () => {
                    onRemove(entry);
                  },
                }),
              }}
              action={
                removable ? (
                  <button
                    type="button"
                    className="icon row-action"
                    aria-label="Прибрати з історії"
                    title="Прибрати з історії"
                    onClick={() => {
                      onRemove(entry);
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
  const [selected, setSelected] = useState<string | null>(null);
  // Every visit shows what was played since the last one.
  useEffect(() => {
    store.refresh();
  }, [store]);
  return (
    <>
      <h1>Історія</h1>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'failed' && (
        <LoadError
          title="Не вдалося завантажити історію"
          reason={state.reason}
          onRetry={() => {
            store.refresh();
          }}
        />
      )}
      {state.status === 'loaded' &&
        (state.days.length === 0 ? (
          <Empty title="Тут з’являються пісні, які ви слухаєте" message={null} />
        ) : (
          state.days.map((day) => (
            <Day
              key={day.title}
              day={day}
              selected={selected}
              onSelect={setSelected}
              onRemove={(entry) => {
                store.remove([entry]);
              }}
            />
          ))
        ))}
    </>
  );
}
