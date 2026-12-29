/**
 * SALAH-ALERTS: what only Today's card needs (it loads with the card, once the flag is on), kept out of salahAlerts.ts so
 * Today itself carries just the flag.
 */
/** This phone's notifications, as the card needs them. */
export type PushNow = 'on' | 'off' | 'blocked' | 'other';
export function pushNow(state: string | null | undefined): PushNow {
  return state === 'on' || state === 'off' || state === 'blocked' ? state : 'other';
}

const LINE = 'wmt.salah-alerts-line.v1';

/**
 * "Salah alerts are on" shows on the first day only (Reviewer, 25 Dec 19:26): the day it was first shown is kept on this
 * phone, and on any later day it isn't shown again.
 */
export function firstDayLine(today: string, storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): boolean {
  if (!storage) return true;
  try {
    const first = storage.getItem(LINE);
    if (!first) {
      storage.setItem(LINE, today);
      return true;
    }
    return first === today;
  } catch {
    return true;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

