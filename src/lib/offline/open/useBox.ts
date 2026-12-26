import { useEffect, useState } from 'react';
import type { MemberStore } from '../types';
import { EMPTY_BOX, readBox, type Box } from './box';

/** What's waiting and what was refused, kept up to date. */
export function useBox(store: MemberStore | null): Box {
  const [box, setBox] = useState<Box>(EMPTY_BOX);
  useEffect(() => {
    setBox(EMPTY_BOX);
    if (!store) return undefined;
    let here = true;
    const read = () => void readBox(store).then((now) => { if (here) setBox(now); }, () => undefined);
    read();
    const stop = store.subscribe((event) => { if (event.type !== 'cleared') read(); });
    return () => { here = false; stop(); };
  }, [store]);
  return box;
}
