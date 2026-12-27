import { ChevronRight } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';

import type { MenuAnchor } from './context';

/** One line of a menu: it does something, or opens a list of its own. */
export interface Choice {
  readonly key: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly run?: () => void;
  readonly choices?: readonly Choice[];
}

const MARGIN = 8;

/** The lines of one level of a menu that can be chosen. */
function linesOf(menu: Element): HTMLButtonElement[] {
  return [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].filter(
    (line) => !line.disabled && line.closest('[role="menu"]') === menu,
  );
}

function step(menu: Element, key: string): void {
  const lines = linesOf(menu);
  const at = lines.findIndex((line) => line === document.activeElement);
  const last = lines.length - 1;
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? last
        : key === 'ArrowDown'
          ? (at + 1) % lines.length
          : at <= 0
            ? last
            : at - 1;
  lines[next]?.focus();
}

/** A submenu opens to the side that has room for it. */
function Submenu({
  label,
  choices,
  onChoose,
}: {
  readonly label: string;
  readonly choices: readonly Choice[];
  readonly onChoose: (choice: Choice) => void;
}): ReactElement {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (element === null) return;
    const box = element.getBoundingClientRect();
    if (box.right > window.innerWidth - MARGIN) element.dataset['side'] = 'left';
    const over = box.bottom - (window.innerHeight - MARGIN);
    if (over > 0) element.style.top = `${String(-over)}px`;
  }, []);
  return (
    <div className="menu submenu" role="menu" aria-label={label} ref={menu}>
      {choices.map((choice) => (
        <button
          key={choice.key}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            onChoose(choice);
          }}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** A menu at a point of the window. It goes away with a choice, Esc or a press anywhere else. */
export function Popup({
  label,
  choices,
  at,
  onClose,
}: {
  readonly label: string;
  readonly choices: readonly Choice[];
  readonly at: MenuAnchor;
  readonly onClose: () => void;
}): ReactElement {
  const menu = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<string | null>(null);
  /** Set when the keyboard opened a submenu, so that it takes the keyboard. */
  const enter = useRef(false);

  useLayoutEffect(() => {
    const element = menu.current;
    if (element === null) return;
    element.showPopover();
    const { width, height } = element.getBoundingClientRect();
    const left = at.alignRight ? at.x - width : at.x;
    const top = at.y + height > window.innerHeight - MARGIN ? at.above - height : at.y;
    element.style.left = `${String(Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN)))}px`;
    element.style.top = `${String(Math.max(MARGIN, top))}px`;
    if (at.byKeyboard) linesOf(element)[0]?.focus();
    else element.focus();
  }, [at]);

  useLayoutEffect(() => {
    if (opened === null || !enter.current) return;
    enter.current = false;
    const submenu = menu.current?.querySelector('[role="menu"]');
    if (submenu !== null && submenu !== undefined) linesOf(submenu)[0]?.focus();
  }, [opened]);

  /** Closes, and gives the keyboard back to the button that opened the menu. */
  function leave(): void {
    if (menu.current?.contains(document.activeElement) === true && at.byKeyboard) {
      at.opener?.focus();
    }
    onClose();
  }

  useEffect(() => {
    function outside(event: Event): void {
      const target = event.target;
      if (!(target instanceof Node)) return;
      // The button that opened the menu closes it with its own click.
      if (menu.current?.contains(target) === true || at.opener?.contains(target) === true) return;
      onClose();
    }
    function onKey(event: globalThis.KeyboardEvent): void {
      if (event.key === 'Escape') {
        // Esc closes the menu and nothing under it.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (at.byKeyboard) at.opener?.focus();
        onClose();
      } else if (event.ctrlKey || event.altKey || event.metaKey || event.key === 'Tab') {
        onClose();
      }
    }
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('wheel', outside, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('wheel', outside, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [at, onClose]);

  function choose(choice: Choice): void {
    leave();
    choice.run?.();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const focused = document.activeElement;
    const level = focused?.closest('[role="menu"]') ?? menu.current;
    if (level === null) return;
    const parent = choices.find((choice) => choice.key === opened);
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown':
      case 'Home':
      case 'End':
        event.preventDefault();
        step(level, event.key);
        break;
      case 'ArrowRight': {
        const key = focused instanceof HTMLElement ? focused.dataset['submenu'] : undefined;
        if (key === undefined) break;
        event.preventDefault();
        enter.current = true;
        setOpened(key);
        break;
      }
      case 'ArrowLeft':
        if (level === menu.current || parent === undefined) break;
        event.preventDefault();
        menu.current?.querySelector<HTMLElement>(`[data-submenu="${parent.key}"]`)?.focus();
        setOpened(null);
        break;
      case 'Enter':
      case ' ':
        break;
      default:
        return;
    }
    // These keys are the menu's: the player behind it does not act on them.
    event.stopPropagation();
  }

  return (
    <div
      className="menu context-menu"
      popover="manual"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      ref={menu}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      {choices.map((choice) =>
        choice.choices === undefined ? (
          <button
            key={choice.key}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={choice.disabled}
            onClick={() => {
              choose(choice);
            }}
            onPointerEnter={() => {
              setOpened(null);
            }}
          >
            {choice.label}
          </button>
        ) : (
          <div key={choice.key} className="menu-parent" role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-haspopup="menu"
              aria-expanded={opened === choice.key}
              data-submenu={choice.key}
              onPointerEnter={() => {
                setOpened(choice.key);
              }}
              onClick={(event) => {
                enter.current = event.detail === 0;
                setOpened(choice.key);
              }}
            >
              {choice.label}
              <ChevronRight aria-hidden />
            </button>
            {opened === choice.key && (
              <Submenu label={choice.label} choices={choice.choices} onChoose={choose} />
            )}
          </div>
        ),
      )}
    </div>
  );
}
