import { createContext, useContext } from 'react';
import type { MySpace } from '../lib/spaces';

/** The Space the member is using now. Set by AppGate; every screen inside the app can read it. */
export const SpaceContext = createContext<MySpace | null>(null);

export function useSpace(): MySpace {
  const space = useContext(SpaceContext);
  if (!space) throw new Error('useSpace() is only available inside the app (AppGate).');
  return space;
}

/** What to call the group in a sentence: "WMT", or another group by its own name. On a sample page, with no group, WMT. */
export const groupWord = (space: Pick<MySpace, 'slug' | 'name'> | null) => (space && space.slug !== 'wmt' ? space.name : 'WMT');
export const useGroupWord = () => groupWord(useContext(SpaceContext));
