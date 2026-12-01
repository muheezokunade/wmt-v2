import { createContext, useContext } from 'react';
import type { MySpace } from '../lib/spaces';

/** The Space the member is using now. Set by AppGate; every screen inside the app can read it. */
export const SpaceContext = createContext<MySpace | null>(null);

export function useSpace(): MySpace {
  const space = useContext(SpaceContext);
  if (!space) throw new Error('useSpace() is only available inside the app (AppGate).');
  return space;
}
