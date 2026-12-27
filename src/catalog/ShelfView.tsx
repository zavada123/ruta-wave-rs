import { useEffect, useState, type ReactElement, type ReactNode } from 'react';

import type { Shelf } from '../bindings';
import { Card } from './Card';
import { itemKey, linksOf, tileIcon, type LinkItem, type RowDensity } from './items';
import { useOpen } from './open';
import { Row } from './Row';
import { ScrollArrows } from './ScrollArrows';
import { useScroller } from './useScroller';
import { t } from '../i18n';

/** Narrowest a mood button may be, and the gap between two. */
const linkWidth = 180;
const linkGap = 16;

/** `0xAARRGGBB` as a CSS colour. */
function colour(argb: number): string {
  return `#${(argb & 0xffffff).toString(16).padStart(6, '0')}`;
}

function ExploreTiles({ links }: { readonly links: readonly LinkItem[] }): ReactElement {
  const onOpen = useOpen();
  return (
    <div className="tiles">
      {links.map(({ title, page }) => {
        const Icon = tileIcon(page.browseId);
        return (
          <button
            key={page.browseId}
            type="button"
            className="tile"
            onClick={() => {
              onOpen(page, title);
            }}
          >
            {Icon !== null && <Icon aria-hidden />}
            {title}
          </button>
        );
      })}
    </div>
  );
}

/** Mood and genre buttons with their coloured edge. */
function LinkGrid({
  links,
  twoRows,
}: {
  readonly links: readonly LinkItem[];
  /** Whether the rest is behind "Show all". */
  readonly twoRows: boolean;
}): ReactElement {
  const onOpen = useOpen();
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(1);
  useEffect(() => {
    if (element === null) return;
    const sizes = new ResizeObserver(() => {
      const fit = Math.floor((element.clientWidth + linkGap) / (linkWidth + linkGap));
      setColumns(Math.max(fit, 1));
    });
    sizes.observe(element);
    return () => {
      sizes.disconnect();
    };
  }, [element]);
  const shown = twoRows ? links.slice(0, columns * 2) : links;
  return (
    <div className="links" ref={setElement}>
      {shown.map(({ title, page, stripe }) => (
        <button
          key={`${page.browseId}${page.params ?? ''}`}
          type="button"
          className="link"
          style={stripe === null ? undefined : { borderLeftColor: colour(stripe) }}
          onClick={() => {
            onOpen(page, title);
          }}
        >
          {title}
        </button>
      ))}
    </div>
  );
}

function ShelfHeader({
  title,
  strapline,
  onMore,
  children,
}: {
  readonly title: string | null;
  readonly strapline: string | null;
  readonly onMore: (() => void) | null;
  readonly children?: ReactElement | null;
}): ReactElement | null {
  if (title === null && strapline === null && onMore === null) return null;
  return (
    <div className="shelf-header">
      <div>
        {strapline !== null && <p className="strapline">{strapline}</p>}
        {title !== null && <h2>{title}</h2>}
      </div>
      {onMore !== null && (
        <button type="button" className="pill more" onClick={onMore}>
          {t('Показати всі')}
        </button>
      )}
      {children}
    </div>
  );
}

/** A row of cards, or columns of four rows, that scrolls sideways. */
function Carousel({
  shelf,
  onMore,
}: {
  readonly shelf: Shelf;
  readonly onMore: (() => void) | null;
}): ReactElement {
  const [attach, arrows] = useScroller();
  const rows = shelf.layout === 'rows';
  const artists = shelf.items[0]?.target.kind === 'artist';
  return (
    <>
      <ShelfHeader title={shelf.title ?? null} strapline={shelf.strapline ?? null} onMore={onMore}>
        <ScrollArrows arrows={arrows} />
      </ShelfHeader>
      <div className="fit">
        <ul
          className={rows ? 'carousel columns' : 'carousel cards'}
          data-artists={artists}
          ref={attach}
        >
          {shelf.items.map((item, index) =>
            rows ? (
              <Row key={itemKey(item, index)} item={item} density="compact" />
            ) : (
              <Card key={itemKey(item, index)} item={item} />
            ),
          )}
        </ul>
      </div>
    </>
  );
}

export function RowList({
  items,
  density,
}: {
  readonly items: Shelf['items'];
  readonly density: RowDensity;
}): ReactElement {
  return (
    <ul className="rows">
      {items.map((item, index) => (
        <Row key={itemKey(item, index)} item={item} density={density} />
      ))}
    </ul>
  );
}

export function CardGrid({
  items,
  lead = null,
}: {
  readonly items: Shelf['items'];
  /** A card of the app's own before the site's. */
  readonly lead?: ReactNode;
}): ReactElement {
  return (
    <div className="fit">
      <ul className="grid cards">
        {lead}
        {items.map((item, index) => (
          <Card key={itemKey(item, index)} item={item} />
        ))}
      </ul>
    </div>
  );
}

interface Props {
  readonly shelf: Shelf;
  /** Behind "Show all"; `null` when there is nothing to open. */
  readonly onMore: (() => void) | null;
}

function body({ shelf, onMore }: Props): ReactElement {
  const links = linksOf(shelf);
  const header = (
    <ShelfHeader title={shelf.title ?? null} strapline={shelf.strapline ?? null} onMore={onMore} />
  );
  if (links?.every((link) => tileIcon(link.page.browseId) !== null) === true) {
    return <ExploreTiles links={links} />;
  }
  if (links !== null) {
    return (
      <>
        {header}
        <LinkGrid links={links} twoRows={onMore !== null} />
      </>
    );
  }
  switch (shelf.layout) {
    case 'cards':
    case 'rows':
      return <Carousel shelf={shelf} onMore={onMore} />;
    case 'grid':
      return (
        <>
          {header}
          <CardGrid items={shelf.items} />
        </>
      );
    case 'list':
      return (
        <>
          {header}
          <RowList items={shelf.items} density="detailed" />
        </>
      );
  }
}

export function ShelfView(props: Props): ReactElement {
  const label = props.shelf.title ?? props.shelf.strapline ?? undefined;
  return (
    <section className="shelf" aria-label={label}>
      {body(props)}
    </section>
  );
}
