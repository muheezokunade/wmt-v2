import type { MySpace } from './spaces';
import { savedUserId } from './auth/storage';

/**
 * ADHKAAR-OWNER (Muheez, 2 Jan 2027): open to WMT's owner, and to the people he named (adhkaarPeople.ts), while the texts are being checked. Kept apart
 * from adhkaar.ts, so what every opening downloads doesn't bring the texts. Nothing here is a secret: the texts are the same
 * for everybody, and what a member has said never leaves the phone.
 */
export const adhkaarOwnerOnly = import.meta.env.VITE_ADHKAAR_OWNER_ONLY === 'true';

export const adhkaarOpen = (space: Pick<MySpace, 'slug' | 'role'>) => !adhkaarOwnerOnly || (space.slug === 'wmt' && space.role === 'owner');

const keyFor = (user: string) => `wmt.adhkaar.${user}`;
/** Opened on this phone: so it's offered with no connection too, when the app can't read whose Space this is. */
export function adhkaarOpenedHere(user: string) {
  try { if (window.localStorage.getItem(keyFor(user)) === null) window.localStorage.setItem(keyFor(user), '{}'); } catch { /* private browsing: only offered online */ }
}
export function adhkaarOnThisPhone(): boolean {
  if (!adhkaarOwnerOnly) return true;
  try {
    const user = savedUserId();
    return Boolean(user) && window.localStorage.getItem(keyFor(user!)) !== null;
  } catch { return false; }
}
