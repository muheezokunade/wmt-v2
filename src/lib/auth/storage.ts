/**
 * Where the sign-in session is kept. SESS-01 (Muheez, 15 Dec): members stay signed in until they sign out.
 *
 * Normally: localStorage, with no end date. With "Stay signed in on this phone" off (a shared phone):
 * sessionStorage, so the session ends when the browser or installed app is closed.
 * Every storage call is wrapped: private windows and blocked storage must not break sign-in.
 */

/** In sessionStorage, so the choice ends with the session it's about. */
const SESSION_ONLY = 'wmt.session_only';
/** Before SESS-01 a sign-in ended 60 days after it was made, at this time. No longer read. */
const OLD_END_DATE = 'wmt.remember_until';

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
export function setStaySignedIn(stay: boolean): void {
  attempt(() => {
    if (stay) store('session')?.removeItem(SESSION_ONLY);
    else store('session')?.setItem(SESSION_ONLY, '1');
  }, undefined);
  attempt(() => store('local')?.removeItem(OLD_END_DATE), undefined);
}

/** True when the session must not outlive the open app, because the member chose that. */
export function endsWithTheApp(): boolean {
  return attempt(() => store('session')?.getItem(SESSION_ONLY) === '1', false);
}

/**
 * Storage adapter for the Supabase client. Reads from either store; writes to the one
 * that matches the member's choice and clears the other.
 */
export const authStorage = {
  getItem(key: string): string | null {
    return attempt(() => store('local')?.getItem(key) ?? null, null) ?? attempt(() => store('session')?.getItem(key) ?? null, null);
  },
  setItem(key: string, value: string): void {
    const [keep, drop] = endsWithTheApp() ? [store('session'), store('local')] : [store('local'), store('session')];
    attempt(() => {
      keep?.setItem(key, value);
      drop?.removeItem(key);
    }, undefined);
  },
  removeItem(key: string): void {
    attempt(() => store('local')?.removeItem(key), undefined);
    attempt(() => store('session')?.removeItem(key), undefined);
  },
};

/**
 * A session made before SESS-01 with "Remember this phone" off sits in sessionStorage with no note of the choice.
 * Note it, so the next token refresh doesn't move it to localStorage and quietly keep it. Runs once, before the client starts.
 */
export function honourOldChoice(key: string): void {
  attempt(() => {
    const session = store('session');
    if (session?.getItem(key) && !store('local')?.getItem(key)) session.setItem(SESSION_ONLY, '1');
  }, undefined);
}

/** In sessionStorage: this tab's sign-in was ended from somewhere else, so the sign-in page says so. */
const ENDED = 'wmt.signed-out-elsewhere';
export function noteEnded(ended: boolean): void {
  attempt(() => (ended ? store('session')?.setItem(ENDED, '1') : store('session')?.removeItem(ENDED)), undefined);
}
export const wasEnded = (): boolean => attempt(() => store('session')?.getItem(ENDED) === '1', false);

/** Is a sign-in saved on this device? The Supabase client removes it only when it has really ended. */
/** Where the member's session is saved (supabase.ts uses it). */
export const AUTH_STORAGE_KEY = 'wmt-auth';

/** 21 Dec: the public website shows "Open Today" instead of Join / Sign in to a member signed in on this device. */
export function signedInHere(): boolean {
  return hasSavedSession(AUTH_STORAGE_KEY);
}

/** The saved sign-in's access token, if it's good for another minute at least. Null: the client has to refresh it first. */
export function savedAccess(now = Date.now()): { token: string; userId: string } | null {
  const raw = authStorage.getItem(AUTH_STORAGE_KEY);
  return attempt(() => {
    const saved = JSON.parse(raw ?? 'null') as { access_token?: string; expires_at?: number; user?: { id?: string } } | null;
    if (!saved?.access_token || !saved.user?.id || !saved.expires_at || saved.expires_at * 1000 < now + 60_000) return null;
    return { token: saved.access_token, userId: saved.user.id };
  }, null);
}

/** The saved sign-in's access token, good or not. */
export function savedToken(key: string): string | null {
  const raw = authStorage.getItem(key);
  return attempt(() => (JSON.parse(raw ?? 'null') as { access_token?: string } | null)?.access_token ?? null, null);
}

/** Whose sign-in is saved on this device, whether or not its token is still good. */
export function savedUserId(): string | null {
  const raw = authStorage.getItem(AUTH_STORAGE_KEY);
  return attempt(() => (JSON.parse(raw ?? 'null') as { user?: { id?: string } } | null)?.user?.id ?? null, null);
}

export function hasSavedSession(key: string): boolean {
  const raw = authStorage.getItem(key);
  return attempt(() => Boolean(raw && (JSON.parse(raw) as { refresh_token?: string } | null)?.refresh_token), false);
}
