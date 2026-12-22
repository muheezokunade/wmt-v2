import { useState, useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
};

/** M-01: whether the phone says it has no connection. */
export const useOffline = (): boolean => useSyncExternalStore(subscribe, () => navigator.onLine === false, () => false);

/**
 * M-01: opening the app without a connection. True from the moment the phone says it's offline until the app has what it
 * waits for. It stays true when the connection comes back, so the screen that says so also carries on from there.
 */
export function useCutOff(waiting: boolean): boolean {
  const offline = useOffline();
  const [cutOff, setCutOff] = useState(false);
  const now = waiting && (offline || cutOff);
  if (now !== cutOff) setCutOff(now);
  return now;
}
