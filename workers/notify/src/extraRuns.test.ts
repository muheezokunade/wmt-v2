// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_BUDGET } from './sender';
import { EMAIL_REQUESTS } from './email';
import { DRAIN_PATH, EXTRA_RUNS, drainToken, everyMinute, handleDrain, startExtraRun, type DrainEnv } from './extraRuns';

afterEach(() => vi.unstubAllGlobals());

const BASE = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', SEND_ENABLED: 'true' };
const quiet = { log: () => undefined, error: () => undefined };

type Row = { id: string; user_id: string; title: string; body: string; url: string; urgent: boolean; devices: Array<{ endpoint: string; p256dh: string; auth: string }> };
const fixture = (count: number, devices = 1): Row[] => Array.from({ length: count }, (_, i) => ({
  id: `synthetic-${i}`, user_id: 'synthetic', title: 'Fixture', body: 'Never sent', url: '/today', urgent: false,
  devices: Array.from({ length: devices }, (_, d) => ({ endpoint: `https://push.example.test/device-${d}`, p256dh: 'fake', auth: 'fake' })),
}));

/**
 * A fake Workers runtime: every invocation (the cron run and each extra run) has its own count of outside
 * requests, and a request over 50 is refused as Workers refuses it. A fake database claims what fits the
 * budget asked for. ownBudget false makes the called run share its caller's 50, the case the fallback is for.
 */
function fakeRuntime(queued: Row[], options: { ownBudget?: boolean } = {}) {
  const ownBudget = options.ownBudget ?? true;
  const stack: number[] = [];
  const invocations: number[] = [];
  const claimed = new Set<string>();
  const state = { sent: 0, claimBudgets: [] as number[], runs: 0 };
  const begin = () => { stack.push(invocations.length); invocations.push(0); };
  const end = () => { stack.pop(); };
  const charge = () => {
    const i = stack[stack.length - 1]!;
    if ((invocations[i] ?? 0) >= REQUEST_BUDGET) throw new Error('Too many subrequests.');
    invocations[i] = (invocations[i] ?? 0) + 1;
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    charge();
    const body = JSON.parse(init.body);
    if (url.endsWith('/claim_notification_batch')) {
      state.claimBudgets.push(body.p_budget);
      state.runs += 1;
      const batch: Row[] = [];
      let cost = 2;
      for (let next = queued[0]; next && cost + next.devices.length <= body.p_budget; next = queued[0]) {
        if (claimed.has(next.id)) throw new Error(`claimed twice: ${next.id}`);
        claimed.add(next.id);
        cost += next.devices.length;
        batch.push(next);
        queued.shift();
      }
      return Response.json(batch);
    }
    if (url.endsWith('/report_notifications')) return Response.json(body.p_reports.length);
    throw new Error(`unexpected request to ${url}`);
  }));
  const push = vi.fn(async () => { charge(); state.sent += 1; return 201; });
  const env: DrainEnv = {
    ...BASE,
    NOTIFY_SELF: {
      async fetch(request: Request) {
        charge(); // A service binding call counts as one of the caller's outside requests.
        if (ownBudget) begin();
        try {
          return await handleDrain(request, env, push, quiet);
        } finally {
          if (ownBudget) end();
        }
      },
    },
  };
  const minute = async (emailRequests = 0, minuteEnv: DrainEnv = env) => {
    begin();
    try {
      return await everyMinute(minuteEnv, push, emailRequests, async () => {
        for (let i = 0; i < emailRequests; i += 1) charge(); // A full email run.
      }, quiet);
    } finally {
      end();
    }
  };
  return { env, push, state, invocations, minute };
}

describe('F-02 step 2: extra runs within the minute', () => {
  it('F-02 step 2: a full claim starts up to three extra runs, each within its own 50 requests', async () => {
    const queued = fixture(1000);
    const { state, invocations, minute } = fakeRuntime(queued);
    const first = await minute();
    expect(first).toMatchObject({ claimed: 47, requests: 49, full: true });
    expect(state.claimBudgets).toEqual([49, 49, 49, 50]);
    expect(invocations).toHaveLength(1 + EXTRA_RUNS);
    expect(invocations).toEqual([50, 50, 50, 50]);
    expect(state.sent).toBe(47 + 47 + 47 + 48);
  });

  it('F-02 step 2: 1,000 single-device reminders go out in 6 minutes instead of 21', async () => {
    const queued = fixture(1000);
    const { state, invocations, minute } = fakeRuntime(queued);
    let minutes = 0;
    while (queued.length) {
      await minute();
      minutes += 1;
    }
    expect(state.sent).toBe(1000);
    expect(minutes).toBe(6);
    expect(Math.max(...invocations)).toBeLessThanOrEqual(REQUEST_BUDGET);
  });

  it('F-02 step 2: with email on, 1,000 reminders still go out in 6 minutes', async () => {
    const queued = fixture(1000);
    const { state, invocations, minute } = fakeRuntime(queued);
    expect(EMAIL_REQUESTS).toBe(21);
    let minutes = 0;
    while (queued.length) {
      await minute(EMAIL_REQUESTS);
      minutes += 1;
    }
    expect(state.claimBudgets.slice(0, 4)).toEqual([28, 49, 49, 50]);
    expect(state.sent).toBe(1000);
    expect(minutes).toBe(6);
    expect(Math.max(...invocations)).toBeLessThanOrEqual(REQUEST_BUDGET);
  });

  it('F-02 step 2: no extra run when the claim is not full', async () => {
    const queued = fixture(30);
    const { state, invocations, minute } = fakeRuntime(queued);
    const result = await minute();
    expect(result).toMatchObject({ claimed: 30, full: false });
    expect(invocations).toHaveLength(1);
    expect(state.runs).toBe(1);
  });

  it('F-02 step 2: if a called run shares its caller\'s 50 requests, it claims nothing and step 1 still drains 1,000 in about 21 minutes', async () => {
    const queued = fixture(1000);
    const { state, invocations, minute } = fakeRuntime(queued, { ownBudget: false });
    let minutes = 0;
    while (queued.length) {
      const before = queued.length;
      await minute();
      // Only the cron run claimed: the extra run's claim was refused before it reached the database.
      expect(before - queued.length).toBeLessThanOrEqual(47);
      minutes += 1;
    }
    expect(state.sent).toBe(1000);
    expect(minutes).toBe(22);
    expect(Math.max(...invocations)).toBeLessThanOrEqual(REQUEST_BUDGET);
  });

  it('F-02 step 2: without the binding the minute is exactly step 1 (50 requests, 48 reminders)', async () => {
    const queued = fixture(100);
    const { env, state, invocations, minute } = fakeRuntime(queued);
    const result = await minute(0, { ...env, NOTIFY_SELF: undefined });
    expect(result).toMatchObject({ claimed: 48, requests: 50, full: true });
    expect(state.claimBudgets).toEqual([50]);
    expect(invocations).toEqual([50]);
  });

  it('F-02 step 2: the drain route refuses anyone without the Worker\'s own token, and run numbers past three', async () => {
    const push = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const env: DrainEnv = { ...BASE };
    const url = `https://wmt-notify.example.test${DRAIN_PATH}`;
    expect((await handleDrain(new Request(url, { method: 'POST', headers: { 'x-notify-hop': '1' } }), env, push, quiet)).status).toBe(403);
    expect((await handleDrain(new Request(url, { method: 'POST', headers: { 'x-notify-hop': '1', 'x-notify-drain': await drainToken('other key') } }), env, push, quiet)).status).toBe(403);
    expect((await handleDrain(new Request(url), env, push, quiet)).status).toBe(405);
    const token = await drainToken('service');
    for (const hop of ['0', '4', 'x', '']) {
      expect((await handleDrain(new Request(url, { method: 'POST', headers: { 'x-notify-hop': hop, 'x-notify-drain': token } }), env, push, quiet)).status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(token).not.toContain('service');
  });

  it('F-02 step 2: never starts a run past the third, and a failed call only logs', async () => {
    const calls: string[] = [];
    const errors: string[] = [];
    const env: DrainEnv = { ...BASE, NOTIFY_SELF: { async fetch(request: Request) { calls.push(request.headers.get('x-notify-hop') ?? ''); throw new Error('binding unavailable'); } } };
    await startExtraRun(env, EXTRA_RUNS + 1, { log: () => undefined, error: (m: string) => errors.push(m) });
    await startExtraRun(env, 0, { log: () => undefined, error: (m: string) => errors.push(m) });
    expect(calls).toEqual([]);
    await expect(startExtraRun(env, 1, { log: () => undefined, error: (m: string) => errors.push(m) })).resolves.toBeUndefined();
    expect(calls).toEqual(['1']);
    expect(errors).toEqual(['notify extra run 1: binding unavailable']);
  });
});
