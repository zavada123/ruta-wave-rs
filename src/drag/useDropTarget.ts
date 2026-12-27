import { useState, type DragEvent } from 'react';

import { DRAG, parseDrag, type Drag } from './payload';

interface Handlers {
  readonly onDragOver: (event: DragEvent) => void;
  readonly onDragLeave: (event: DragEvent) => void;
  readonly onDrop: (event: DragEvent) => void;
}

/**
 * A place things can be dropped on. `accepts` sees only the kinds a drag carries; `over` says
 * that one it takes is above it.
 */
export function useDropTarget(
  accepts: (kinds: readonly string[]) => boolean,
  drop: (drag: Drag) => void,
): { readonly over: boolean; readonly handlers: Handlers } {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver(event) {
        if (!accepts(event.dataTransfer.types)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setOver(true);
      },
      onDragLeave(event) {
        const to = event.relatedTarget;
        if (!(to instanceof Node) || !event.currentTarget.contains(to)) setOver(false);
      },
      onDrop(event) {
        setOver(false);
        if (!accepts(event.dataTransfer.types)) return;
        event.preventDefault();
        event.stopPropagation();
        const drag = parseDrag(event.dataTransfer.getData(DRAG.any));
        if (drag !== null) drop(drag);
      },
    },
  };
}

export type DropLine = 'before' | 'after' | null;

/**
 * A row that others can be put before or after, by the half of it the pointer is over. It takes
 * the drags that have `kind`; without `drop` it takes none.
 */
export function useRowDrop(
  kind: string,
  drop: ((drag: Drag, after: boolean) => void) | undefined,
): { readonly line: DropLine; readonly handlers: Handlers } {
  const [line, setLine] = useState<DropLine>(null);
  function accepts(event: DragEvent): boolean {
    return drop !== undefined && event.dataTransfer.types.includes(kind);
  }
  function lowerHalf(event: DragEvent): boolean {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY >= box.top + box.height / 2;
  }
  return {
    line,
    handlers: {
      onDragOver(event) {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        setLine(lowerHalf(event) ? 'after' : 'before');
      },
      onDragLeave(event) {
        const to = event.relatedTarget;
        if (!(to instanceof Node) || !event.currentTarget.contains(to)) setLine(null);
      },
      onDrop(event) {
        setLine(null);
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const drag = parseDrag(event.dataTransfer.getData(DRAG.any));
        if (drag !== null) drop?.(drag, lowerHalf(event));
      },
    },
  };
}
