import { createContext, useContext, useSyncExternalStore } from 'react';
import type { MemberStore, Sender } from '../types';
import type { OpenOffline } from './kit';

export type OfflineNow = {
  /** Null while the switch is off or nobody is signed in: every offline screen then stays away. */
  store: MemberStore | null;
  sender: Sender | null;
  /** Today was opened from the copy on the phone, and the server hasn't confirmed the sign-in since. */
  openedHere: boolean;
  /** Opens a member's store. For signing out, which can be asked before `store` is there, or where nothing opens it ("Reconnecting"). */
  open?: OpenOffline;
};
export const OfflineContext = createContext<OfflineNow>({ store: null, sender: null, openedHere: false });
export const useOfflineNow = (): OfflineNow => useContext(OfflineContext);

const subscribe = (changed: () => void) => {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
};
/** The phone says it has no connection. (#703 brings the same hook in src/app; this one goes when that is on main.) */
export const useNoConnection = (): boolean => useSyncExternalStore(subscribe, () => navigator.onLine === false, () => false);
