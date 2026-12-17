import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUSY_MS, memberFetch } from './fetch';

const onAuthStateChange = vi.fn();
const signOutOfSupabase = vi.fn();
let saved = false;
vi.mock('../supabase', () => ({ supabase: () => ({ auth: { onAuthStateChange, signOut: signOutOfSupabase } }), isSignInSaved: () => saved }));
const { SLOW_MS, signOut, watchUser } = await import('./session');

const REFRESH = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
const READ = 'https://x.supabase.co/rest/v1/memberships';
const answer = (status: number) => vi.fn(async () => new Response('{}', { status }));

beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); window.sessionStorage.clear(); saved = false; signOutOfSupabase.mockReset(); });
afterEach(() => vi.useRealTimers());

describe('SESS-01: what the Supabase client is told', () => {
  it('turns "too many requests" on a refresh into "try later", and waits before asking again', async () => {
    const send = answer(429);
    const go = memberFetch('wmt-auth', 'public', send);
    expect((await go(REFRESH)).status).toBe(503);
    expect((await go(REFRESH)).status).toBe(503);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(BUSY_MS + 1);
    await go(REFRESH);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([200, 400, 401, 403, 404])('passes a %i on a refresh through, so an ended sign-in ends', async (status) => {
    expect((await memberFetch('wmt-auth', 'public', answer(status))(REFRESH)).status).toBe(status);
  });

  it('leaves "too many requests" alone everywhere else', async () => {
    expect((await memberFetch('wmt-auth', 'public', answer(429))('https://x.supabase.co/auth/v1/otp')).status).toBe(429);
  });

  it('never reads as a stranger while a sign-in is saved', async () => {
    const send = answer(200);
    const go = memberFetch('wmt-auth', 'public', send);
    const stranger = { headers: { Authorization: 'Bearer public' } };
    expect((await go(READ, stranger)).status).toBe(200); // Nobody is signed in: public pages read this way.
    window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r1' }));
    await expect(go(READ, stranger)).rejects.toThrow(TypeError);
    await expect(go(READ, {})).rejects.toThrow(TypeError);
    expect((await go(READ, { headers: { Authorization: 'Bearer members-own' } })).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('SESS-01: who is signed in', () => {
  const session = { user: { id: 'u1', email: 'a@example.test' } };
  const watch = () => {
    let tell: (event: string, value: unknown) => void = () => undefined;
    onAuthStateChange.mockImplementation((callback: typeof tell) => { tell = callback; return { data: { subscription: { unsubscribe: vi.fn() } } }; });
    const seen: unknown[] = [];
    const stop = watchUser((now) => seen.push(now));
    return { seen, stop, tell: (event: string, value: unknown) => tell(event, value) };
  };

  it('is reconnecting, not signed out, when the client says nobody but the sign-in is saved', () => {
    saved = true;
    const { seen, tell } = watch();
    tell('INITIAL_SESSION', null);
    tell('TOKEN_REFRESHED', session);
    expect(seen).toEqual(['reconnecting', { id: 'u1', email: 'a@example.test' }]);
  });

  it('is signed out when nothing is saved', () => {
    const { seen, tell } = watch();
    vi.advanceTimersByTime(SLOW_MS + 1);
    tell('INITIAL_SESSION', null);
    expect(seen).toEqual([null]);
  });

  it('says it is reconnecting after a few seconds, and not once it has an answer', () => {
    saved = true;
    const slow = watch();
    vi.advanceTimersByTime(SLOW_MS + 1);
    expect(slow.seen).toEqual(['reconnecting']);
    const quick = watch();
    quick.tell('INITIAL_SESSION', session);
    vi.advanceTimersByTime(SLOW_MS + 1);
    expect(quick.seen).toHaveLength(1);
  });

  it('signs out on this device even when Supabase cannot be reached', async () => {
    signOutOfSupabase.mockResolvedValueOnce({ error: new Error('offline') }).mockResolvedValueOnce({ error: null });
    await signOut();
    expect(signOutOfSupabase.mock.calls).toEqual([[], [{ scope: 'local' }]]);
    signOutOfSupabase.mockReset().mockResolvedValueOnce({ error: null });
    await signOut();
    expect(signOutOfSupabase.mock.calls).toEqual([[]]);
  });
});
