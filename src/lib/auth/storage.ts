/**
 * Where the sign-in session is kept: "Remember this phone for 60 days" (07 C20).
 *
 * Remembered: localStorage, until 60 days after sign-in. Not remembered: sessionStorage,
 * so the session ends when the browser or installed app is closed.
 * Every storage call is wrapped: private windows and blocked storage must not break sign-in.
 */

export const REMEMBER_KEY = 'wmt.remember_until';
export const REMEMBER_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

type Store = Storage;

function store(kind: 'local' | 'session'): Store | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Call before signing in, so the new session lands in the right place. */
export function setRemember(remember: boolean, now = Date.now()): void {
  const local = store('local');
  if (!local) return;
  attempt(() => {
    if (remember) local.setItem(REMEMBER_KEY, String(now + REMEMBER_DAYS * DAY_MS));
    else local.removeItem(REMEMBER_KEY);
  }, undefined);
}

export function isRemembered(now = Date.now()): boolean {
  const until = Number(attempt(() => store('local')?.getItem(REMEMBER_KEY) ?? null, null));
  return Number.isFinite(until) && until > now;
}

/**
 * Storage adapter for the Supabase client. Reads from either store; writes to the one
 * that matches the member's choice and clears the other.
 */
export const authStorage = {
  getItem(key: string): string | null {
    return attempt(() => store('local')?.getItem(key) ?? store('session')?.getItem(key) ?? null, null);
  },
  setItem(key: string, value: string): void {
    const [keep, drop] = isRemembered() ? [store('local'), store('session')] : [store('session'), store('local')];
    attempt(() => {
      keep?.setItem(key, value);
      drop?.removeItem(key);
    }, undefined);
  },
  removeItem(key: string): void {
    attempt(() => {
      store('local')?.removeItem(key);
      store('session')?.removeItem(key);
    }, undefined);
  },
};

/**
 * After 60 days a remembered session is dropped, so the member signs in again.
 * Runs once before the Supabase client starts.
 */
export function dropExpiredRememberedSession(storageKeyPrefix: string, now = Date.now()): void {
  const local = store('local');
  if (!local) return;
  attempt(() => {
    const raw = local.getItem(REMEMBER_KEY);
    if (raw === null || Number(raw) > now) return;
    local.removeItem(REMEMBER_KEY);
    for (let i = local.length - 1; i >= 0; i -= 1) {
      const key = local.key(i);
      if (key?.startsWith(storageKeyPrefix)) local.removeItem(key);
    }
  }, undefined);
}
