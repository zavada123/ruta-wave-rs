import type { ReactElement } from 'react';

import { ScrollArrows } from './ScrollArrows';
import { useScroller } from './useScroller';

export interface ChipButton {
  readonly title: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}

/** Filters on one line, with arrows when they do not all fit. */
export function ChipRow({ chips }: { readonly chips: readonly ChipButton[] }): ReactElement {
  const [attach, arrows] = useScroller();
  return (
    <div className="chip-row">
      <div className="chips" role="group" aria-label="Фільтри" ref={attach}>
        {chips.map((chip, index) => (
          <button
            key={`${String(index)}-${chip.title}`}
            type="button"
            className="chip"
            aria-pressed={chip.selected}
            onClick={chip.onSelect}
          >
            {chip.title}
          </button>
        ))}
      </div>
      <ScrollArrows arrows={arrows} />
    </div>
  );
}
