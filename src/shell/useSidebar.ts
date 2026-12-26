import { useState, useSyncExternalStore } from 'react';

// Below this width the sidebar folds away, as in the original.
const narrowQuery = '(max-width: 1099px)';

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(narrowQuery);
  media.addEventListener('change', onChange);
  return () => {
    media.removeEventListener('change', onChange);
  };
}

function isNarrow(): boolean {
  return window.matchMedia(narrowQuery).matches;
}

export function useSidebar(): { readonly visible: boolean; readonly toggle: () => void } {
  const narrow = useSyncExternalStore(subscribe, isNarrow);
  const [collapsed, setCollapsed] = useState(false);
  const [shownWhileNarrow, setShownWhileNarrow] = useState(false);
  const [wasNarrow, setWasNarrow] = useState(narrow);
  if (narrow !== wasNarrow) {
    setWasNarrow(narrow);
    setShownWhileNarrow(false);
  }

  const visible = narrow ? shownWhileNarrow : !collapsed;

  function toggle(): void {
    if (narrow) setShownWhileNarrow(!visible);
    else setCollapsed(visible);
  }

  return { visible, toggle };
}
