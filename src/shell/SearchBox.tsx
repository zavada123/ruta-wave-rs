import { History, Search, Trash2, X } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
} from 'react';

import { commands, type Item, type PastSearch, type Suggestions } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { itemKey, pageOf } from '../catalog/items';
import { useOpen } from '../catalog/open';
import { searchQuery } from '../navigation';
import { usePlayerStore } from '../player/context';
import { t } from '../i18n';

/** How many past searches are offered, and how long typing rests before asking. */
const HISTORY_LIMIT = 7;
const DEBOUNCE = 150;

const nothing: Suggestions = { history: [], queries: [], items: [] };

type Row =
  | { readonly kind: 'past'; readonly past: PastSearch }
  | { readonly kind: 'query'; readonly query: string }
  | { readonly kind: 'item'; readonly item: Item };

/** What the app's shortcuts can ask of the search field. */
export interface SearchHandle {
  /** Takes the focus with the text selected, and offers. */
  readonly open: () => void;
}

interface Props {
  readonly ref: Ref<SearchHandle>;
  /** What the shown page searched for; empty on other pages. */
  readonly shownQuery: string;
  /** Changes with the page shown. */
  readonly place: string;
  readonly signedIn: boolean;
  readonly onSearch: (query: string) => void;
}

function rowKey(row: Row, index: number): string {
  if (row.kind === 'past') return `past-${row.past.token}`;
  return row.kind === 'query' ? `query-${row.query}` : itemKey(row.item, index);
}

/** The typed start of a suggestion stands out from what it adds. */
function Completion({
  query,
  typed,
}: {
  readonly query: string;
  readonly typed: string;
}): ReactElement {
  const starts = typed !== '' && query.toLowerCase().startsWith(typed.toLowerCase());
  return starts ? (
    <span className="suggestion-text">
      {query.slice(0, typed.length)}
      <span className="rest">{query.slice(typed.length)}</span>
    </span>
  ) : (
    <span className="suggestion-text">{query}</span>
  );
}

function RowBody({ row, typed }: { readonly row: Row; readonly typed: string }): ReactElement {
  if (row.kind === 'past') {
    return (
      <>
        <History aria-hidden />
        <span className="suggestion-text">{row.past.query}</span>
      </>
    );
  }
  if (row.kind === 'query') {
    return (
      <>
        <Search aria-hidden />
        <Completion query={row.query} typed={typed} />
      </>
    );
  }
  const { item } = row;
  const subtitle = item.subtitle ?? null;
  return (
    <>
      <Artwork src={item.thumbnail ?? null} round={item.target.kind === 'artist'} />
      <span className="track-text">
        <span className="title">{item.title}</span>
        {subtitle !== null && <span className="track-byline">{subtitle}</span>}
      </span>
    </>
  );
}

/** The search field and what it offers below while one types. */
export function SearchBox({ ref, shownQuery, place, signedIn, onSearch }: Props): ReactElement {
  const store = usePlayerStore();
  const openPage = useOpen();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(shownQuery);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(nothing);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [forgotten, setForgotten] = useState<ReadonlySet<string>>(new Set());

  // The field shows what the page searched for.
  const [shownPlace, setShownPlace] = useState(place);
  if (place !== shownPlace) {
    setShownPlace(place);
    setText(shownQuery);
    setOpen(false);
    setHighlighted(null);
  }
  useEffect(() => {
    input.current?.blur();
  }, [place]);

  useImperativeHandle(ref, () => ({
    open() {
      input.current?.select();
      setOpen(true);
    },
  }));

  const query = searchQuery(text);
  // A guest who typed nothing is offered nothing: there are no past searches.
  const offers = query !== null || signedIn;

  useEffect(() => {
    if (!open || !offers) return;
    let current = true;
    function show(suggestions: Suggestions): void {
      if (!current) return;
      setFound(suggestions);
      setHighlighted(null);
    }
    const timer = window.setTimeout(
      () => {
        commands.suggestions(query).then(
          (reply) => {
            show(reply.kind === 'loaded' ? reply.suggestions : nothing);
          },
          () => {
            show(nothing);
          },
        );
      },
      query === null ? 0 : DEBOUNCE,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, offers, query]);

  const rows: Row[] = offers
    ? [
        ...found.history
          .filter((past) => !forgotten.has(past.token))
          .slice(0, HISTORY_LIMIT)
          .map((past): Row => ({ kind: 'past', past })),
        ...found.queries.map((each): Row => ({ kind: 'query', query: each })),
        ...found.items.map((item): Row => ({ kind: 'item', item })),
      ]
    : [];
  const visible = open && rows.length > 0;
  const firstItem = rows.findIndex((row) => row.kind === 'item');

  function close(): void {
    setOpen(false);
    setHighlighted(null);
  }

  function search(wanted: string): void {
    setText(wanted);
    close();
    input.current?.blur();
    onSearch(wanted);
  }

  function activate(row: Row): void {
    if (row.kind === 'past') {
      search(row.past.query);
      return;
    }
    if (row.kind === 'query') {
      search(row.query);
      return;
    }
    close();
    input.current?.blur();
    const page = pageOf(row.item);
    // A song starts with its radio.
    if (page === null) store.play(row.item);
    else openPage(page, row.item.title);
  }

  function forget({ token }: PastSearch): void {
    setForgotten((old) => new Set(old).add(token));
    setHighlighted(null);
    function restore(): void {
      setForgotten((old) => new Set([...old].filter((each) => each !== token)));
      store.notify(t('Не вдалося видалити запит'));
    }
    commands.forgetSearch(token).then((reply) => {
      if (reply.kind === 'failed') restore();
    }, restore);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (event.ctrlKey || event.altKey) return;
      event.preventDefault();
      setOpen(true);
      if (rows.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((old) => {
        if (old === null) return step > 0 ? 0 : rows.length - 1;
        return (old + step + rows.length) % rows.length;
      });
    } else if (event.key === 'Escape') {
      // First the list goes, then the text, then the focus.
      event.preventDefault();
      if (visible) close();
      else if (text !== '') {
        setText('');
        close();
      } else input.current?.blur();
    }
  }

  return (
    <form
      role="search"
      className="search"
      onSubmit={(event) => {
        event.preventDefault();
        const row = visible && highlighted !== null ? rows[highlighted] : undefined;
        if (row !== undefined) activate(row);
        else if (query !== null) search(query);
      }}
    >
      <Search aria-hidden />
      <input
        ref={input}
        type="search"
        aria-label={t('Пошук')}
        aria-controls="suggestions"
        aria-activedescendant={
          visible && highlighted !== null ? `suggestion-${String(highlighted)}` : undefined
        }
        placeholder={t('Шукайте пісні, альбоми, виконавців')}
        maxLength={200}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          setHighlighted(null);
        }}
        // Gaining the focus alone offers nothing: it also comes back after a dialog closes.
        onClick={() => {
          setOpen(true);
        }}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      {text !== '' && (
        <button
          type="button"
          className="icon clear"
          aria-label={t('Очистити пошук')}
          title={t('Очистити пошук')}
          data-keeps-focus
          onClick={() => {
            setText('');
            setOpen(true);
            input.current?.focus();
          }}
        >
          <X aria-hidden />
        </button>
      )}
      <ul
        id="suggestions"
        className="suggestions"
        role="listbox"
        aria-label={t('Підказки')}
        data-keeps-focus
        hidden={!visible}
      >
        {rows.map((row, index) => (
          <li
            key={rowKey(row, index)}
            role="presentation"
            data-divided={index === firstItem && index > 0}
          >
            <button
              id={`suggestion-${String(index)}`}
              type="button"
              role="option"
              className="suggestion"
              data-kind={row.kind}
              aria-selected={index === highlighted}
              tabIndex={-1}
              onClick={() => {
                activate(row);
              }}
            >
              <RowBody row={row} typed={text.trim()} />
            </button>
            {row.kind === 'past' && (
              <button
                type="button"
                className="icon forget"
                aria-label={t('Видалити з нещодавніх пошуків')}
                title={t('Видалити з нещодавніх пошуків')}
                tabIndex={-1}
                onClick={() => {
                  forget(row.past);
                }}
              >
                <Trash2 aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </form>
  );
}
