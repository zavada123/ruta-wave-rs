import { Fragment, type ReactElement } from 'react';

import type { Credit } from '../bindings';
import { linked } from './segments';
import { useOpen } from './open';

/** A name that opens its page. It sits above the button that covers the card or row. */
export function CreditLink({ credit }: { readonly credit: Credit }): ReactElement {
  const open = useOpen();
  return (
    <button
      type="button"
      className="credit"
      onClick={() => {
        open(credit.page, credit.name);
      }}
    >
      {credit.name}
    </button>
  );
}

export function CreditList({ credits }: { readonly credits: readonly Credit[] }): ReactElement {
  return (
    <>
      {credits.map((credit, index) => (
        <Fragment key={`${String(index)}-${credit.page.browseId}`}>
          {index > 0 && ', '}
          <CreditLink credit={credit} />
        </Fragment>
      ))}
    </>
  );
}

/** A line of the site with the names it links to made into links. */
export function LinkedLine({
  line,
  credits,
}: {
  readonly line: string;
  readonly credits: readonly Credit[];
}): ReactElement {
  return (
    <>
      {linked(line, credits).map((segment, index) =>
        segment.credit === null ? (
          <Fragment key={index}>{segment.text}</Fragment>
        ) : (
          <CreditLink key={index} credit={segment.credit} />
        ),
      )}
    </>
  );
}
