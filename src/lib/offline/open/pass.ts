import { AUTH_STORAGE_KEY, authStorage } from '../../auth/storage';

/**
 * OFFLINE-2: may the sign-in saved on this phone open Today with no connection?
 *
 * That a sign-in is saved isn't enough. When the server refuses a refresh while the last access token still has some
 * minutes to run, the Supabase client keeps the sign-in: with the connection gone by the next opening, it looks like
 * any other. So the phone notes when the server last accepted this member's sign-in, a refusal wipes the note, and
 * without a note nothing opens.
 */

/**
 * How long after the server last accepted the sign-in (proposed on #27, 22 Dec; the Reviewer decides). A week without
 * data is covered, and a phone signed out from somewhere else shows a copy at most a week old.
 */
export const OPEN_DAYS = 7;
const DAY_MS = 86_400_000;
const KEY = 'wmt.offline.pass';

/** `seen`: the latest time this phone's clock has shown since, so putting the clock back gives no extra days. */
type Pass = { userId: string; at: number; seen: number };
export type SavedMember = { id: string; email: string | null };

/** Whose sign-in is saved on this phone, whether or not it still works. */
export function savedMember(): SavedMember | null {
  try {
    const saved = JSON.parse(authStorage.getItem(AUTH_STORAGE_KEY) ?? 'null') as { refresh_token?: string; user?: { id?: string; email?: string } } | null;
    return saved?.refresh_token && saved.user?.id ? { id: saved.user.id, email: saved.user.email ?? null } : null;
  } catch {
    return null;
  }
}

/**
 * A device marked as shared: "Stay signed in on this phone" was off, so the sign-in is kept only until the app closes
 * (auth/storage.ts) and not in localStorage. When that can't be read, the answer is yes: nothing is kept.
 */
export function isSharedDevice(): boolean {
  try {
    return window.localStorage.getItem(AUTH_STORAGE_KEY) === null;
  } catch {
    return true;
  }
}

function read(): Pass | null {
  try {
    const pass = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Pass | null;
    return pass && typeof pass.userId === 'string' && Number.isFinite(pass.at) && Number.isFinite(pass.seen) ? pass : null;
  } catch {
    return null;
  }
}
function write(pass: Pass): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(pass));
  } catch {
    // Not noted: without a connection this phone shows "Reconnecting", as it always did.
  }
}

/** The server has just accepted this member's sign-in. */
export function acceptSignIn(userId: string, now = Date.now()): void {
  write({ userId, at: now, seen: now });
}

/** The server refused it, or she is signing out. */
export function endPass(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked, so the note can't be read either.
  }
}

/** The member whose copy may open now without the server, or null. */
export function openPass(now = Date.now()): SavedMember | null {
  const member = savedMember();
  const pass = read();
  if (!member || !pass || pass.userId !== member.id || isSharedDevice()) return null;
  // A clock put back by more than a day (small corrections are ordinary): it can't say how long it has been.
  if (now < pass.seen - DAY_MS) return null;
  const latest = Math.max(now, pass.seen);
  if (latest - pass.at > OPEN_DAYS * DAY_MS) return null;
  if (latest > pass.seen) write({ ...pass, seen: latest });
  return member;
}

const isRefresh = (url: string) => url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token');
const isSignIn = (url: string) => /\/auth\/v1\/(token|verify)(\?|$)/.test(url);
/** Not a decision about the sign-in: too slow, too early, too many. */
const NOT_AN_ANSWER = [408, 425, 429];

/** The database's "this sign-in has ended" (PT401), or Auth's. An expired token is a 401 too, and says nothing of the kind. */
async function saysEnded(response: Response): Promise<boolean> {
  if (response.status !== 401 && response.status !== 403) return false;
  try {
    const body = (await response.clone().json()) as { message?: string; error_code?: string } | null;
    return body?.message === 'session_ended' || body?.error_code === 'session_not_found';
  } catch {
    return false;
  }
}

/**
 * Wraps the fetch under the Supabase client (supabase.ts) and notes what the server says about the sign-in. The answer
 * itself passes through untouched. Only a sign-in call can say yes: a read that works proves no more than the access token.
 * Any call can say no: once a sign-in is ended ("Sign out everywhere" on another phone, or an admin), the database
 * answers `session_ended` to everything (F-19), up to an hour before the next refresh is refused.
 */
export function noteSignIn(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const response = await send(input, init);
    if (!isSignIn(url)) {
      if (await saysEnded(response)) endPass();
      return response;
    }
    if (response.ok) {
      try {
        // A Wi-Fi sign-in page also answers 200, but not with a member in it.
        const body = (await response.clone().json()) as { access_token?: string; user?: { id?: string } } | null;
        if (body?.access_token && body.user?.id) acceptSignIn(body.user.id);
      } catch {
        // Not an answer from Supabase.
      }
    } else if (isRefresh(url) && response.status >= 400 && response.status < 500 && !NOT_AN_ANSWER.includes(response.status)) {
      endPass();
    }
    return response;
  };
}
