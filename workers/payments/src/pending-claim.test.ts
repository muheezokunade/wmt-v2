// @vitest-environment node
// AP-08 (#297): the pending-payment sweep claims fairly and durably. A fake database models both reads:
// the old pending_payments_to_verify (newest first, no claim) and claim_pending_payments (oldest first,
// 2-minute lease), and a fake Paystack counts how often each payment is verified. No real provider.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sweepPending, type Env } from './handler';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const MIN = 60_000;

/** `count` pending payments, wmt-00 the oldest (29 minutes) to the newest (2 minutes); none paid yet. */
function world(count: number, opts: { paystackDown?: () => boolean } = {}) {
  let clock = 0;
  const pending = Array.from({ length: count }, (_, i) => ({ reference: `wmt-${String(i).padStart(2, '0')}`, ageMs: (29 - (27 * i) / Math.max(count - 1, 1)) * MIN }));
  const leases = new Map<string, number>();
  const verified = new Map<string, number>();
  const oldestFirst = () => [...pending].sort((a, b) => b.ageMs - a.ageMs);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const args = JSON.parse(init?.body ?? '{}') as { p_limit?: number };
    const name = url.split('/').pop() ?? '';
    if (name === 'pending_payments_to_verify') {
      return Response.json(oldestFirst().reverse().slice(0, Math.min(args.p_limit ?? 20, 50)).map(({ reference }) => ({ reference })));
    }
    if (name === 'claim_pending_payments') {
      const free = oldestFirst().filter((p) => (leases.get(p.reference) ?? -1) <= clock).slice(0, Math.min(args.p_limit ?? 20, 50));
      for (const p of free) leases.set(p.reference, clock + 2 * MIN);
      return Response.json(free.map(({ reference }) => ({ reference, attempts: 1 })));
    }
    if (url.includes('/transaction/verify/')) {
      const ref = decodeURIComponent(url.split('/').pop() ?? '');
      verified.set(ref, (verified.get(ref) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 1)); // let an overlapping run interleave
      if (opts.paystackDown?.()) return new Response('upstream down', { status: 503 });
      return Response.json({ status: true, data: { status: 'abandoned', reference: ref } });
    }
    return new Response(null, { status: 204 });
  }));
  return { verified, advance: (ms: number) => { clock += ms; } };
}

describe('AP-08 (#297): the pending-payment sweep claims fairly and durably', () => {
  it('AP-08: two overlapping sweeps never verify the same payment', async () => {
    const { verified } = world(10);
    await Promise.all([sweepPending(ENV), sweepPending(ENV)]);
    expect([...verified.values()].every((n) => n === 1)).toBe(true);
    expect(verified.size).toBe(10);
  });

  it('AP-08: with a backlog, the oldest payments are verified first', async () => {
    const { verified } = world(30);
    await sweepPending(ENV);
    expect([...verified.keys()].sort()).toEqual(Array.from({ length: 20 }, (_, i) => `wmt-${String(i).padStart(2, '0')}`));
  });

  it('AP-08: a payment whose run failed is verified again once its lease runs out, not before', async () => {
    let down = true;
    const w = world(3, { paystackDown: () => down });
    await sweepPending(ENV);
    down = false;
    await sweepPending(ENV);
    expect([...w.verified.values()]).toEqual([1, 1, 1]);
    w.advance(2 * MIN);
    await sweepPending(ENV);
    expect([...w.verified.values()]).toEqual([2, 2, 2]);
  });
});
