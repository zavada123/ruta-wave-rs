import { createContext, useContext } from 'react';

import type { BrowseTarget } from '../bindings';

export type OpenPage = (page: BrowseTarget, title: string) => void;

export const OpenContext = createContext<OpenPage | null>(null);

export function useOpen(): OpenPage {
  const open = useContext(OpenContext);
  if (open === null) throw new Error('no page opener above this component');
  return open;
}
