import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memberFetch } from '../../auth/fetch';
import { OPEN_DAYS, acceptSignIn, endPass, isSharedDevice, noteSignIn, openPass } from './pass';

// OFFLINE-2: which saved sign-ins may open Today with no connection.
const REFRESH = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
const DAY = 86_400_000;
const T0 = Date.parse('2027-01-10T08:00:00Z');
const signedIn = (id = 'u1', store: Storage = window.localStorage) =>
  store.setItem('wmt-auth', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id, email: `${id}@example.test` } }));
const says = (status: number, body: unknown = {}) => noteSignIn(vi.fn(async () => new Response(JSON.stringify(body), { status })));

beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });

describe('OFFLINE-2: a saved sign-in opens Today only if the server last said yes, and lately', () => {
  it('opens for the member the server accepted', () => {
    signedIn();
    acceptSignIn('u1', T0);
    expect(openPass(T0 + 1000)).toEqual({ id: 'u1', email: 'u1@example.test' });
  });

  it('never opens on a saved sign-in alone, for someone else, or with nobody signed in', () => {
    signedIn();
    expect(openPass(T0)).toBeNull();
    acceptSignIn('u2', T0);
    expect(openPass(T0)).toBeNull();
    window.localStorage.removeItem('wmt-auth');
    acceptSignIn('u1', T0);
    expect(openPass(T0)).toBeNull();
  });

  it(`stops after ${OPEN_DAYS} days`, () => {
    signedIn();
    acceptSignIn('u1', T0);
    expect(openPass(T0 + OPEN_DAYS * DAY)).not.toBeNull();
    expect(openPass(T0 + OPEN_DAYS * DAY + 1)).toBeNull();
  });

  it('putting the clock back gives no extra days', () => {
    signedIn();
    acceptSignIn('u1', T0);
    expect(openPass(T0 + 6 * DAY)).not.toBeNull();
    expect(openPass(T0 + 1 * DAY), 'back by five days').toBeNull();
    expect(openPass(T0 + 6 * DAY - 3_600_000), 'back by an hour: an ordinary correction').not.toBeNull();
    // And once the days have been seen to run out, they stay run out.
    expect(openPass(T0 + 8 * DAY)).toBeNull();
  });

  it('a device marked as shared never opens offline', () => {
    signedIn('u1', window.sessionStorage);
    acceptSignIn('u1', T0);
    expect(isSharedDevice()).toBe(true);
    expect(openPass(T0)).toBeNull();
  });

  it('blocked storage counts as shared', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied'); });
    expect(isSharedDevice()).toBe(true);
    expect(openPass(T0)).toBeNull();
    spy.mockRestore();
  });
});

describe('OFFLINE-2: what counts as the server saying yes or no', () => {
  const session = { access_token: 'a', refresh_token: 'r2', user: { id: 'u1' } };

  it('a refresh or a sign-in it accepted', async () => {
    signedIn();
    await says(200, session)(REFRESH);
    expect(openPass()).not.toBeNull();
    endPass();
    await says(200, session)('https://x.supabase.co/auth/v1/verify');
    expect(openPass()).not.toBeNull();
  });

  it.each([400, 401, 403, 404])('a refused refresh (%i) ends it, though the sign-in is still saved', async (status) => {
    signedIn();
    acceptSignIn('u1');
    await says(status, { error_code: 'refresh_token_not_found' })(REFRESH);
    expect(window.localStorage.getItem('wmt-auth')).not.toBeNull();
    expect(openPass()).toBeNull();
  });

  it.each([408, 425, 429, 500, 502, 503])('%i on a refresh is no answer: nothing changes', async (status) => {
    signedIn();
    acceptSignIn('u1');
    await says(status)(REFRESH);
    expect(openPass()).not.toBeNull();
  });

  it('a read that works after the refusal brings nothing back', async () => {
    signedIn();
    acceptSignIn('u1');
    await says(400)(REFRESH);
    await says(200, session)('https://x.supabase.co/rest/v1/rpc/today_start');
    expect(openPass()).toBeNull();
  });

  it('a Wi-Fi sign-in page answering 200 proves nothing, and a dropped connection changes nothing', async () => {
    signedIn();
    await noteSignIn(vi.fn(async () => new Response('<html>Welcome to Hotel Wi-Fi</html>', { status: 200 })))(REFRESH);
    expect(openPass()).toBeNull();
    acceptSignIn('u1');
    await expect(noteSignIn(vi.fn(async () => { throw new TypeError('Failed to fetch'); }))(REFRESH)).rejects.toThrow(TypeError);
    expect(openPass()).not.toBeNull();
  });

  it('ends when the database says the sign-in has ended, before any refresh is refused', async () => {
    signedIn();
    acceptSignIn('u1');
    const body = { code: 'PT401', details: 'This sign-in has ended. Sign in again.', hint: null, message: 'session_ended' };
    const answer = await says(401, body)('https://x.supabase.co/rest/v1/profiles?select=id');
    expect(await answer.json()).toEqual(body);
    expect(openPass()).toBeNull();
    acceptSignIn('u1');
    await says(403, { code: 403, error_code: 'session_not_found', msg: 'gone' })('https://x.supabase.co/auth/v1/user');
    expect(openPass()).toBeNull();
  });

  it('an expired token, or a page she may not see, is not that', async () => {
    signedIn();
    acceptSignIn('u1');
    await says(401, { code: 'PGRST303', message: 'JWT expired' })('https://x.supabase.co/rest/v1/profiles');
    await says(403, { code: '42501', message: 'not_allowed' })('https://x.supabase.co/rest/v1/rpc/admin_members');
    await noteSignIn(vi.fn(async () => new Response('<html>', { status: 403 })))('https://x.supabase.co/rest/v1/profiles');
    expect(openPass()).not.toBeNull();
  });

  it('a wrong email code says nothing about the sign-in that is saved', async () => {
    signedIn();
    acceptSignIn('u1');
    await says(403)('https://x.supabase.co/auth/v1/verify');
    expect(openPass()).not.toBeNull();
  });

  it('passes every answer through untouched, under the fetch the app already uses (SESS-01)', async () => {
    const send = memberFetch('wmt-auth', 'public', says(200, session));
    expect(await (await send(REFRESH)).json()).toEqual(session);
    acceptSignIn('u1');
    signedIn();
    // Too many requests becomes "try later" for the client, and isn't a refusal here either.
    expect((await memberFetch('wmt-auth', 'public', says(429))(REFRESH)).status).toBe(503);
    expect(openPass()).not.toBeNull();
  });
});
