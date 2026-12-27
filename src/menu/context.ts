import { createContext, useContext, type MouseEvent } from 'react';

import type { MenuSubject } from './actions';

/** Where a menu is to appear. */
export interface MenuAnchor {
  readonly x: number;
  readonly y: number;
  /** Where the menu ends when there is no room below `y`. */
  readonly above: number;
  /** The menu's right side is at `x`, as under a button at the end of a row. */
  readonly alignRight: boolean;
  readonly byKeyboard: boolean;
  /** The button that opened it: it closes it too, and takes the keyboard back. */
  readonly opener: HTMLElement | null;
}

export type OpenMenu = (subject: MenuSubject, at: MenuAnchor) => void;

export const MenuContext = createContext<OpenMenu | null>(null);

export function useItemMenu(): OpenMenu {
  const open = useContext(MenuContext);
  if (open === null) throw new Error('no menu above this component');
  return open;
}

/** For the right button, and the menu key of a keyboard. */
export function useContextMenu(): (subject: MenuSubject, event: MouseEvent) => void {
  const open = useItemMenu();
  return (subject, event) => {
    event.preventDefault();
    event.stopPropagation();
    open(subject, {
      x: event.clientX,
      y: event.clientY,
      above: event.clientY,
      alignRight: false,
      byKeyboard: event.button !== 2,
      opener: null,
    });
  };
}

/** Whether someone is signed in, and how to say that an action needs them to be. */
export interface AccountGate {
  readonly signedIn: boolean;
  readonly ask: (reason: string) => void;
}

export const AccountGateContext = createContext<AccountGate | null>(null);

export function useAccountGate(): AccountGate {
  const gate = useContext(AccountGateContext);
  if (gate === null) throw new Error('no menu above this component');
  return gate;
}
