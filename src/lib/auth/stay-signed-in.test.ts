import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUSY_MS, letSignInGo, memberFetch } from './fetch';

const onAuthStateChange = vi.fn();
const signOutOfSupabase = vi.fn();
const refreshSession = vi.fn();
let saved = false;
vi.mock('../supabase', () => ({ supabase: () => ({ auth: { onAuthStateChange, signOut: signOutOfSupabase, refreshSession } }), isSignInSaved: () => saved }));
const putBack = vi.fn();
const stopPushEverywhere = vi.fn(async () => putBack);
const stopPushHere = vi.fn(async () => undefined);
const doneLeaving = vi.fn();
vi.mock('../pushOff', () => ({ stopPushEverywhere, stopPushHere, dropPushHere: vi.fn(), keepPushHere: vi.fn(), doneLeaving }));
const { wasEnded } = await import('./storage');
const { LEAVE_MS, SLOW_MS, signOut, signOutEverywhere, watchUser } = await import('./session');

const REFRESH = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
const READ = 'https://x.supabase.co/rest/v1/memberships';
const answer = (status: number) => vi.fn(async () => new Response('{}', { status }));

beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); window.sessionStorage.clear(); saved = false; signOutOfSupabase.mockReset(); });
afterEach(() => vi.useRealTimers());

describe('A sign-in ended from another phone', () => {
  const ended = { code: 'PT401', details: 'This sign-in has ended. Sign in again.', hint: null, message: 'session_ended' };
  const says = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const as = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
  const read = async (body: unknown, token = 'mine', status = 401) => {
    const response = await memberFetch('wmt-auth', 'public', says(status, body))(READ, as(token));
    await vi.advanceTimersByTimeAsync(0);
    return response;
  };
  beforeEach(() => {
    window.localStorage.setItem('wmt-auth', JSON.stringify({ access_token: 'mine', refresh_token: 'r', user: { id: 'u1' } }));
    onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    refreshSession.mockReset().mockResolvedValue({ data: { session: null }, error: { name: 'AuthApiError', status: 400 } });
    signOutOfSupabase.mockResolvedValue({ error: null });
    watchUser(vi.fn())();
  });

  it('asks Supabase Auth, and when that refuses too, ends it here at once and the sign-in page can say why', async () => {
    expect(await (await read(ended)).json(), 'the answer itself is untouched').toEqual(ended);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOutOfSupabase.mock.calls).toEqual([[{ scope: 'local' }]]);
    expect(wasEnded()).toBe(true);
    await signOut();
    expect(wasEnded(), 'signing out herself says nothing of the kind').toBe(false);
  });

  it('does nothing for an access token that ran out, a refusal, or a late answer about the sign-in before', async () => {
    await read({ code: 'PGRST303', message: 'JWT expired' });
    await read({ code: '42501', message: 'not_allowed' }, 'mine', 403);
    await read(ended, 'the-one-before');
    expect(refreshSession).not.toHaveBeenCalled();
    expect(wasEnded()).toBe(false);
  });

  it.each([
    ['says the sign-in is fine', { data: { session: { access_token: 'new' } }, error: null }],
    ['is busy or can’t be reached', { data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 503 } }],
  ])('keeps her signed in when Supabase Auth %s', async (_when, reply) => {
    refreshSession.mockResolvedValueOnce(reply);
    await read(ended);
    expect(signOutOfSupabase).not.toHaveBeenCalled();
    expect(wasEnded()).toBe(false);
  });
});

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

  it('still lets a certificate be checked, which anyone may do', async () => {
    window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r1' }));
    const go = memberFetch('wmt-auth', 'public', answer(200));
    expect((await go('https://x.supabase.co/rest/v1/rpc/verify_certificate', { method: 'POST' })).status).toBe(200);
    await expect(go('https://x.supabase.co/rest/v1/rpc/verify_certificates_all', { method: 'POST' })).rejects.toThrow(TypeError);
  });

  it('refuses a refresh while the member signs out, and asks for real again afterwards', async () => {
    const send = answer(200);
    const go = memberFetch('wmt-auth', 'public', send);
    letSignInGo(true);
    expect((await go(REFRESH)).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
    letSignInGo(false);
    expect((await go(REFRESH)).status).toBe(200);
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

  it('signs out on this device only', async () => {
    signOutOfSupabase.mockResolvedValue({ error: new Error('offline') }); // The client removes the session here even so.
    await signOut();
    expect(signOutOfSupabase.mock.calls).toEqual([[{ scope: 'local' }]]);
  });

  it('signs out everywhere, and says so when that could not be done', async () => {
    signOutOfSupabase.mockResolvedValueOnce({ error: null });
    await signOutEverywhere();
    signOutOfSupabase.mockResolvedValueOnce({ error: new Error('Failed to fetch') });
    await expect(signOutEverywhere()).rejects.toMatchObject({ kind: 'network' });
    expect(signOutOfSupabase.mock.calls).toEqual([[{ scope: 'global' }], [{ scope: 'global' }]]);
    const line = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(signOutEverywhere()).rejects.toMatchObject({ kind: 'network' });
    expect(signOutOfSupabase).toHaveBeenCalledTimes(2);
    line.mockRestore();
  });

  it.each([[true, LEAVE_MS], [false, 0]])('when the phone says online is %s, stops waiting for a refresh after %i ms', async (online, wait) => {
    const line = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
    const refresh = memberFetch('wmt-auth', 'public', answer(503));
    let finish: (value: { error: null }) => void = () => undefined;
    signOutOfSupabase.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const leaving = signOut();
    if (wait) expect((await refresh(REFRESH)).status).toBe(503);
    vi.advanceTimersByTime(wait);
    expect((await refresh(REFRESH)).status).toBe(400);
    finish({ error: null });
    await leaving;
    expect((await refresh(REFRESH)).status, 'the next sign-in refreshes as usual').toBe(503);
    line.mockRestore();
  });

  it('SESS-01b: stops notifications before the sign-in ends, and puts them back if signing out everywhere fails', async () => {
    doneLeaving.mockClear();
    const order: string[] = [];
    stopPushHere.mockImplementationOnce(async () => { order.push('push'); return undefined; });
    signOutOfSupabase.mockImplementationOnce(async () => { order.push('sign-in'); return { error: null }; });
    await signOut();
    expect(order).toEqual(['push', 'sign-in']);
    signOutOfSupabase.mockResolvedValueOnce({ error: null });
    await signOutEverywhere();
    expect(putBack).not.toHaveBeenCalled();
    signOutOfSupabase.mockResolvedValueOnce({ error: new Error('Failed to fetch') });
    await expect(signOutEverywhere()).rejects.toMatchObject({ kind: 'network' });
    expect(putBack).toHaveBeenCalledTimes(1);
    signOutOfSupabase.mockClear();
    stopPushEverywhere.mockRejectedValueOnce(new Error('busy'));
    await expect(signOutEverywhere()).rejects.toMatchObject({ kind: 'network' });
    expect(signOutOfSupabase).not.toHaveBeenCalled();
    expect(doneLeaving, 'however each one ended, notifications can be kept again').toHaveBeenCalledTimes(4);
  });
});
