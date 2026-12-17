import { hasSavedSession } from './storage';

/** After "too many requests", don't ask Supabase Auth again for this long. */
export const BUSY_MS = 30_000;

const isRefresh = (url: string) => url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token');

/**
 * SESS-01: the fetch the Supabase client uses. Two things it would otherwise get wrong while a member's
 * access token can't be refreshed (no connection, or Supabase Auth is busy):
 *
 * 1. "Too many requests" (429) on a refresh makes the client delete the sign-in, as if it had been ended. Many
 *    members can share one mobile network address, so that is common and says nothing about this member. It
 *    becomes a 503, which the client treats as "try again later". Every other answer passes through, so a
 *    sign-in that was really ended (signed out elsewhere, account deleted) still ends at once.
 * 2. With no access token the client reads the database as a stranger, and RLS answers with nothing: the app
 *    would say "You're signed in, but not in any Space". While a sign-in is saved, such a read fails instead.
 */
export function memberFetch(storageKey: string, publicKey: string, send: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  let quietUntil = 0;
  const busy = () => new Response(JSON.stringify({ code: 503, msg: 'Sign-in is busy' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (isRefresh(url)) {
      if (Date.now() < quietUntil) return busy();
      const response = await send(input, init);
      if (response.status !== 429) return response;
      quietUntil = Date.now() + BUSY_MS;
      return busy();
    }
    if (url.includes('/rest/v1/')) {
      const sentAs = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('Authorization');
      if ((!sentAs || sentAs === `Bearer ${publicKey}`) && hasSavedSession(storageKey)) throw new TypeError('Not sent: reconnecting the member first');
    }
    return send(input, init);
  };
}
