import type { ReactElement } from 'react';

import type { BrowseTarget } from '../bindings';
import { useOpen } from './open';

/** Covers a card or a row whose click opens a page. */
export function OpenButton({
  page,
  title,
}: {
  readonly page: BrowseTarget;
  readonly title: string;
}): ReactElement {
  const open = useOpen();
  return (
    <button
      type="button"
      className="play-cover"
      aria-label={`Відкрити: ${title}`}
      onClick={() => {
        open(page, title);
      }}
    />
  );
}
