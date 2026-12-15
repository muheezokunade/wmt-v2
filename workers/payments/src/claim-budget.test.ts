// @vitest-environment node
// AP-08 (#296): every payments job stays inside Workers Free's 50 subrequests per run, however much is due,
// and logs its claim size, claimed count, queue age and duration.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { retryDue, sweepPending, type Env } from './handler';
import { chargeRenewals } from './renewals';

const BASE: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * A fake database and Paystack with `available` items due in every queue, where every item takes
 * its costliest path: verify succeeds and is applied; a renewal charge is refused and recorded.
 * Each claim returns at most p_limit items (capped as the SQL caps it). Counts every subrequest.
 */
function busy(available = 500) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    calls.push(url);
    const args = JSON.parse(init?.body ?? '{}') as { p_limit?: number };
    const name = url.split('/').pop() ?? '';
    const take = (cap: number) => Array.from({ length: Math.min(available, args.p_limit ?? cap, cap) }, (_, i) => i);
    if (name === 'payment_queue_age') return new Response('42');
    if (name === 'due_webhook_retries') return new Response(JSON.stringify(take(100).map((i) => ({ id: `e${i}`, event: 'charge.success', payload: { data: { reference: `wmt-${i}` } } }))));
    if (name === 'claim_renewals') return new Response(JSON.stringify(take(1000).map((i) => ({ subscription_id: `s${i}`, reference: `wmt_r${i}`, amount_kobo: 500000, currency: 'NGN', email: 'm@example.test', authorization_code: 'AUTH_x' }))));
    if (name === 'claim_pending_payments') return new Response(JSON.stringify(take(50).map((i) => ({ reference: `wmt-${i}`, attempts: 1 }))));
    if (url.includes('/transaction/verify/')) return new Response(JSON.stringify({ status: true, data: { status: 'success', amount: 500000, currency: 'NGN' } }));
    if (url.endsWith('/transaction/charge_authorization')) return new Response(JSON.stringify({ status: true, data: { status: 'failed', gateway_response: 'Declined' } }));
    if (name === 'apply_payment_success') return new Response(JSON.stringify('applied'));
    return new Response(null, { status: 204 });
  }));
  return calls;
}

const jobs = { retries: retryDue, renewals: chargeRenewals, sweep: sweepPending } as const;

describe('AP-08 (#296): payments claim sizes stay inside the subrequest budget', () => {
  for (const [job, run] of Object.entries(jobs)) {
    it(`AP-08: ${job} at its default claim size makes at most 50 subrequests with a long queue`, async () => {
      const calls = busy();
      vi.spyOn(console, 'log').mockImplementation(() => {});
      await run(BASE);
      expect(calls.length).toBeLessThanOrEqual(50);
    });

    it(`AP-08: ${job} configured far too high is held to the budget`, async () => {
      const calls = busy();
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await run({ ...BASE, RETRIES_BATCH_SIZE: '1000', RENEWALS_BATCH_SIZE: '1000', SWEEP_BATCH_SIZE: '1000' } as Env);
      expect(calls.length).toBeLessThanOrEqual(50);
    });
  }

  it('AP-08: a configured claim size inside the bounds is the one sent', async () => {
    const calls = busy();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent: unknown[] = [];
    const fetchFake = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    await retryDue({ ...BASE, RETRIES_BATCH_SIZE: '4' } as Env);
    for (const [url, init] of fetchFake.mock.calls as Array<[string, { body?: string }]>) {
      if (url.endsWith('/rpc/due_webhook_retries')) sent.push(JSON.parse(init.body ?? '{}').p_limit);
    }
    expect(sent).toEqual([4]);
    expect(calls.filter((u) => u.includes('/transaction/verify/'))).toHaveLength(4);
  });

  it('AP-08: each job logs its claim size, how many it claimed, the queue age and how long it took', async () => {
    busy(3);
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
    await retryDue(BASE);
    await chargeRenewals(BASE);
    await sweepPending(BASE);
    const logged = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === 'payments_job');
    expect(logged.map((l) => [l.job, l.claimed, l.queue_age_s])).toEqual([['retries', 3, 42], ['renewals', 3, 42], ['sweep', 3, 42]]);
    for (const l of logged) {
      expect(typeof l.limit).toBe('number');
      expect(typeof l.ms).toBe('number');
    }
  });
});
