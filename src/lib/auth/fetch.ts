import { hasSavedSession, savedToken } from './storage';

/** After "too many requests", don't ask Supabase Auth again for this long. */
export const BUSY_MS = 30_000;

const isRefresh = (url: string) => url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token');

/** Reads that are the same for everyone, signed in or not (the only function `anon` may run). */
const FOR_EVERYONE = /\/rest\/v1\/rpc\/verify_certificate(\?|$)/;

let leaving = false;
/** While a member signs out, a refresh that can't get through is refused, so the client stops retrying and lets go. */
export function letSignInGo(now: boolean): void { leaving = now; }

let whenEnded: () => void = () => undefined;
/** What to do when the database says this member's sign-in was ended somewhere else (session.ts sets it). */
export function onSignInEnded(act: () => void): void { whenEnded = act; }

/** F-19: the database's own words for a sign-in that is gone. An access token that has only run out is a 401 too. */
async function saysEnded(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  const body = (await response.clone().json().catch(() => null)) as { message?: string } | null;
  return body?.message === 'session_ended';
}

/**
 * SESS-01: the fetch the Supabase client uses. Two things it would otherwise get wrong while a member's
 * access token can't be refreshed (no connection, or Supabase Auth is busy):
 *
 * 1. "Too many requests" (429) on a refresh makes the client delete the sign-in, as if it had been ended. Many
 *    members can share one mobile network address, so that is common and says nothing about this member. It
 *    becomes a 503, which the client treats as "try again later". Every other answer passes through, so a
 *    sign-in that was really ended (signed out elsewhere, account deleted) still ends at once.
 * 2. With no access token the client reads the database as a stranger, and RLS answers with nothing: the app
 *    would say "You're signed in, but not in any Space". While a sign-in is saved, such a read fails instead,
 *    unless it's one that anyone may make.
 *
 * It also hears when the sign-in was ended elsewhere ("Sign out everywhere", or an admin). The access token looks fine
 * for up to an hour after that, so without this the app could only say "Check your connection".
 */
export function memberFetch(storageKey: string, publicKey: string, send: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  let quietUntil = 0;
  const gone = () => new Response(JSON.stringify({ code: 400, error_code: 'refresh_token_not_found', msg: 'Signing out' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  const busy = () => new Response(JSON.stringify({ code: 503, msg: 'Sign-in is busy' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (isRefresh(url)) {
      if (leaving) return gone();
      if (Date.now() < quietUntil) return busy();
      const response = await send(input, init);
      if (response.status !== 429) return response;
      quietUntil = Date.now() + BUSY_MS;
      return busy();
    }
    if (url.includes('/rest/v1/') && !FOR_EVERYONE.test(url)) {
      const sentAs = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('Authorization');
      if ((!sentAs || sentAs === `Bearer ${publicKey}`) && hasSavedSession(storageKey)) throw new TypeError('Not sent: reconnecting the member first');
      const response = await send(input, init);
      // Only the sign-in saved now: a late answer about the one before says nothing about it.
      if (await saysEnded(response) && sentAs === `Bearer ${savedToken(storageKey)}`) whenEnded();
      return response;
    }
    return send(input, init);
  };
}
