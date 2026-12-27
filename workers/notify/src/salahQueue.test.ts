import { afterEach, describe, expect, it, vi } from 'vitest';
import { consume, drillMessages, fanOut } from './salahQueue';
import { drainToken, handleQueueDrill } from './extraRuns';
import { run } from './sender';

// SALAH-QUEUE: made-up keys and devices only. Nothing reaches Supabase, Cloudflare or a push service.
const ENV = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'sb_secret_test', SEND_ENABLED: 'true', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'q' };
const quiet = { log: () => undefined, error: () => undefined };
afterEach(() => vi.unstubAllGlobals());

function db(answers: Record<string, unknown>) {
  const calls: Array<{ name: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    const name = url.split('/rpc/')[1] ?? '';
    calls.push({ name, body: JSON.parse(init.body) });
    if (answers[name] instanceof Error) return new Response('no', { status: 500 });
    return new Response(JSON.stringify(answers[name] ?? null));
  }));
  return calls;
}

describe('salah alerts: more runs in a prayer\'s minute', () => {
  it('without a queue, nothing changes', async () => {
    const calls = db({});
    expect(await fanOut(ENV, quiet)).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('puts one "run once" message in for each run the database allows, with nothing else in it', async () => {
    const calls = db({ salah_fanout: 7 });
    const sent: unknown[][] = [];
    const SALAH_RUNS = { sendBatch: vi.fn(async (m: unknown[]) => { sent.push(m); }) };
    expect(await fanOut({ ...ENV, SALAH_RUNS }, quiet)).toBe(7);
    expect(calls[0]).toEqual({ name: 'salah_fanout', body: { p_most: 60, p_day_cap: 2000 } });
    expect(sent).toEqual([Array.from({ length: 7 }, () => ({ body: { run: 1 } }))]);
  });

  it('an error from the database or the queue: 0, and the minute runs as before', async () => {
    db({ salah_fanout: new Error('down') });
    expect(await fanOut({ ...ENV, SALAH_RUNS: { sendBatch: async () => undefined } }, quiet)).toBe(0);
    db({ salah_fanout: 3 });
    expect(await fanOut({ ...ENV, SALAH_RUNS: { sendBatch: async () => { throw new Error('queue down'); } } }, quiet)).toBe(0);
  });

  it('the cron\'s own run asks for the other notices first while queued runs take the salah alerts', async () => {
    const calls = db({ claim_notification_batch: [] });
    await run(ENV, vi.fn(), 5, undefined, true);
    expect(calls[0]).toEqual({ name: 'claim_notification_batch', body: { p_budget: 5, p_others_first: true } });
    await run(ENV, vi.fn(), 5);
    expect(calls[1]!.body).toEqual({ p_budget: 5 });
  });

  it('a queued message is one ordinary run of three, acknowledged even when the run fails', async () => {
    const calls = db({ claim_notification_batch: new Error('down') });
    const ack = vi.fn();
    await consume({ messages: [{ body: { run: 1 }, ack }] }, ENV, vi.fn(), quiet);
    expect(calls[0]).toEqual({ name: 'claim_notification_batch', body: { p_budget: 5 } });
    expect(ack).toHaveBeenCalledTimes(1);
  });

  it('a drill message is refused outside staging, and still acknowledged', async () => {
    const calls = db({});
    const ack = vi.fn();
    const [m] = drillMessages({ tag: '1', total: 150, auth: 'a'.repeat(22), p256dh: 'b'.repeat(87), sink: 'https://wmt-push-sink-staging.x.workers.dev' });
    await consume({ messages: [{ body: m!.body, ack }] }, { ...ENV, SENTRY_ENVIRONMENT: 'production', DRILL_SINK_ORIGIN: 'https://wmt-push-sink-staging.x.workers.dev' }, vi.fn(), quiet);
    expect(calls).toHaveLength(0);
    expect(ack).toHaveBeenCalledTimes(1);
  });

  it('the staging drill queues 50 messages of three synthetic devices, offsets 0 to 147, behind the drain token', async () => {
    const sink = 'https://wmt-push-sink-staging.x.workers.dev';
    const sent: Array<Array<{ body: { drill: { offset: number } } }>> = [];
    const env = { ...ENV, SENTRY_ENVIRONMENT: 'staging', DRILL_SINK_ORIGIN: sink, SALAH_RUNS: { sendBatch: async (m: unknown[]) => { sent.push(m as never); } } };
    const body = JSON.stringify({ tag: '42', sink, total: 150, auth: 'a'.repeat(22), p256dh: 'b'.repeat(87) });
    const bad = await handleQueueDrill(new Request('https://w/v1/drill-queue/42', { method: 'POST', body, headers: { 'x-notify-drain': 'nope' } }), env);
    expect(bad.status).toBe(403);
    const ok = await handleQueueDrill(new Request('https://w/v1/drill-queue/42', { method: 'POST', body, headers: { 'x-notify-drain': await drainToken(ENV.SUPABASE_SERVICE_KEY) } }), env);
    expect(ok.status).toBe(200);
    expect(sent[0]!.map((m) => m.body.drill.offset)).toEqual(Array.from({ length: 50 }, (_, i) => i * 3));
    const prod = await handleQueueDrill(new Request('https://w/v1/drill-queue/42', { method: 'POST', body, headers: { 'x-notify-drain': await drainToken(ENV.SUPABASE_SERVICE_KEY) } }), { ...env, SENTRY_ENVIRONMENT: 'production' });
    expect(prod.status).toBe(403);
  });

  it('a staging drill message pushes its three rows to the fake sink and logs only numbers', async () => {
    db({});
    const sink = 'https://wmt-push-sink-staging.x.workers.dev';
    const [, m] = drillMessages({ tag: '42', total: 150, auth: 'a'.repeat(22), p256dh: 'b'.repeat(87), sink });
    const lines: string[] = [];
    const push = vi.fn(async () => 201);
    await consume({ messages: [{ body: m!.body, ack: () => undefined }] },
      { ...ENV, SENTRY_ENVIRONMENT: 'staging', DRILL_SINK_ORIGIN: sink, DRILL_SINK: { fetch: async () => new Response(null, { status: 201 }) } },
      push as never, { log: (l: string) => lines.push(l), error: () => undefined });
    expect(push).toHaveBeenCalledTimes(3);
    expect((push.mock.calls as unknown as unknown[][]).map((c) => (c[0] as { endpoint: string }).endpoint)).toEqual([3, 4, 5].map((i) => `${sink}/drill/42/${i}`));
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ drill: '42', offset: 3, sent: 3 });
  });
});
