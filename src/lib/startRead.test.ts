import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetched = vi.fn();
const session = (over: object = {}) => JSON.stringify({ access_token: 'synthetic', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600, user: { id: 'u1' }, ...over });

// Each test is a fresh opening of the app.
async function fresh() {
  vi.resetModules();
  return import('./startRead');
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  fetched.mockReset().mockResolvedValue(new Response('{"spaces":[]}', { status: 200 }));
  vi.stubGlobal('fetch', fetched);
  vi.stubEnv('VITE_SUPABASE_URL', 'http://api.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the first read of the day (TODAY-FAST)', () => {
  it('asks once, as the signed-in member, for the Space they used last', async () => {
    window.localStorage.setItem('wmt-auth', session());
    window.localStorage.setItem('wmt.space', 'space-2');
    const { askTodayStart, startPending } = await fresh();
    askTodayStart('/today');
    askTodayStart('/today');
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/rest/v1/rpc/today_start');
    expect(init.headers).toMatchObject({ apikey: 'anon', Authorization: 'Bearer synthetic' });
    expect(JSON.parse(init.body as string)).toEqual({ p_space: 'space-2', p_slug: null });
    await expect(startPending()).resolves.toMatchObject({ userId: 'u1', start: { spaces: [] } });
  });

  it.each([
    ['another screen', '/you', session()],
    ['nobody signed in', '/today', null],
    ['a sign-in to refresh first', '/today', session({ expires_at: Date.now() / 1000 + 30 })],
    ['an unreadable sign-in', '/today', '{'],
  ])('asks nothing for %s', async (_name, path, saved) => {
    if (saved) window.localStorage.setItem('wmt-auth', saved);
    const { askTodayStart, startPending } = await fresh();
    askTodayStart(path);
    expect(fetched).not.toHaveBeenCalled();
    expect(startPending()).toBeNull();
  });

  it.each([
    ['refused', () => Promise.resolve(new Response('{}', { status: 404 }))],
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['not JSON', () => Promise.resolve(new Response('<html>', { status: 200 }))],
  ])('gives no answer, and no error, when it is %s', async (_name, answer) => {
    window.localStorage.setItem('wmt-auth', session());
    fetched.mockImplementation(answer);
    const { askTodayStart, startPending } = await fresh();
    askTodayStart('/today');
    await expect(startPending()).resolves.toBeNull();
  });

  it('stops waiting when it is slow', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem('wmt-auth', session());
    fetched.mockImplementation((_url: string, init: RequestInit) => new Promise((_ok, fail) => {
      init.signal!.addEventListener('abort', () => fail(new DOMException('stopped', 'AbortError')));
    }));
    const { askTodayStart, startPending, START_WAIT_MS } = await fresh();
    askTodayStart('/today');
    vi.advanceTimersByTime(START_WAIT_MS);
    await expect(startPending()).resolves.toBeNull();
  });
});
