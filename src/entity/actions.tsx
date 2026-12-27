import { Link2 } from 'lucide-react';
import type { ReactElement } from 'react';

import { usePlayerStore } from '../player/context';
import { t } from '../i18n';

export function CopyLink({ url }: { readonly url: string }): ReactElement {
  const store = usePlayerStore();
  return (
    <button
      type="button"
      className="icon round"
      aria-label={t('Скопіювати посилання')}
      title={t('Скопіювати посилання')}
      onClick={() => {
        store.copyLink(url);
      }}
    >
      <Link2 aria-hidden />
    </button>
  );
}
