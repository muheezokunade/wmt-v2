import { useEffect } from 'react';

/** G-15c: keep the screen awake while something is open and visible (where the browser allows it): the reader, a recording. */
export function useWakeLock(on = true) {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wake = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wake || !on) return;
    let lock: Sentinel | null = null;
    let live = true;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      void wake.request('screen').then((sentinel) => {
        if (live) lock = sentinel; else void sentinel.release().catch(() => undefined);
      }, () => undefined);
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => undefined);
    };
  }, [on]);
}
