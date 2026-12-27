import type { ReactElement } from 'react';

import type { BrowseTarget } from '../bindings';
import { useOpen } from './open';
import { t } from '../i18n';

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
      aria-label={t('Відкрити: {title}', { title })}
      onClick={() => {
        open(page, title);
      }}
    />
  );
}
