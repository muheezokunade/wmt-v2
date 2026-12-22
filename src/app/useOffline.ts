import { useSyncExternalStore } from 'react';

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
