import { Link2 } from 'lucide-react';
import type { ReactElement } from 'react';

import { usePlayerStore } from '../player/context';

export function CopyLink({ url }: { readonly url: string }): ReactElement {
  const store = usePlayerStore();
  return (
    <button
      type="button"
      className="icon round"
      aria-label="Копіювати посилання"
      title="Копіювати посилання"
      onClick={() => {
        store.copyLink(url);
      }}
    >
      <Link2 aria-hidden />
    </button>
  );
}
