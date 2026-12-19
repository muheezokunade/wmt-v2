/**
 * INVITE-1: the friend's code she arrived with. Kept apart from friends.ts so the website's first screen loads it
 * without the database client. The app keeps a code it lands with (?friend=CODE) for 30 days: localStorage survives
 * the Google redirect and an email-code sign-in in another tab.
 */
const KEY = 'wmt.friend';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const FRIEND_CODE = /^[A-HJ-NP-Z2-9]{8}$/;

export function normalizeFriendCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return FRIEND_CODE.test(code) ? code : null;
}

/** Keeps ?friend=CODE from the address it opened with. A later code replaces an earlier one. */
export function keepFriendCode(search: string = typeof window === 'undefined' ? '' : window.location.search, now = Date.now()) {
  const code = normalizeFriendCode(new URLSearchParams(search).get('friend'));
  if (!code) return null;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ code, at: now }));
  } catch {
    // Private mode: the code still rides along in the address for this visit.
  }
  return code;
}

/** The kept code, if it's under 30 days old. */
export function readFriendCode(now = Date.now()): string | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as { code?: unknown; at?: unknown };
    const code = normalizeFriendCode(kept.code);
    if (!code || typeof kept.at !== 'number' || now - kept.at > KEEP_MS) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return code;
  } catch {
    return null;
  }
}

export function clearFriendCode() {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing kept */ }
}
