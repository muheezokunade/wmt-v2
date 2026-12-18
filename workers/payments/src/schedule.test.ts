// @vitest-environment node
// A-03 (#333): one production cron for payments, every minute. Each run does exactly one job, so a
// run stays inside Workers Free's 50 subrequests, and every job still runs as often as it did.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ran: string[] = [];
/** AUD-05: the receipts sent to record_job_run, as [job, ok]. */
const receipts: Array<[string, boolean]> = [];
vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
  const sent = JSON.parse(init.body) as { p_job: string; p_ok: boolean };
  receipts.push([sent.p_job, sent.p_ok]);
  return new Response(null, { status: 204 });
}));
vi.mock('./handler', () => ({
  handle: vi.fn(),
  retryDue: vi.fn(async () => { ran.push('retries'); return []; }),
  sweepPending: vi.fn(async () => { ran.push('sweep'); return 0; }),
}));
vi.mock('./renewals', () => ({ chargeRenewals: vi.fn(async () => { ran.push('renewals'); return []; }) }));
vi.mock('./store', () => ({ storeRoom: () => 3, sweepStore: vi.fn(async () => ({})) }));
vi.mock('./reconcile', () => ({ reconcile: vi.fn(async () => { ran.push('reconcile'); return {}; }) }));

const { default: worker } = await import('./index');
const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };

async function runAt(iso: string): Promise<string[]> {
  ran.length = 0;
  const work: Promise<unknown>[] = [];
  worker.scheduled({ cron: '* * * * *', scheduledTime: Date.parse(iso) }, env as never, { waitUntil: (p) => work.push(p) });
  await Promise.all(work);
  return [...ran];
}

describe('A-03 payments schedule: one job per run', () => {
  beforeEach(() => { ran.length = 0; receipts.length = 0; });

  it('runs exactly one job in every minute of a day, and each job as often as before', async () => {
    const tally: Record<string, number> = {};
    for (let minute = 0; minute < 24 * 60; minute++) {
      const at = new Date(Date.UTC(2026, 11, 13, 0, minute)).toISOString();
      const jobs = await runAt(at);
      expect(jobs, at).toHaveLength(1);
      const job = jobs[0] ?? 'none';
      tally[job] = (tally[job] ?? 0) + 1;
    }
    expect(tally.reconcile).toBe(1);   // nightly, 00:32 UTC
    expect(tally.retries).toBe(288);   // every 5 minutes, as before
    expect(tally.renewals).toBe(288);  // every 5 minutes, as before
    expect(tally.sweep).toBe(24 * 60 - 1 - 2 * 288); // every other minute
  });

  it('reconciles once a night, at 00:32 UTC, and nothing else then', async () => {
    expect(await runAt('2026-12-13T00:32:00Z')).toEqual(['reconcile']);
    expect(await runAt('2026-12-13T00:30:00Z')).toEqual(['retries']);
  });

  it('never runs retries and renewals in the same run', async () => {
    expect(await runAt('2026-12-13T10:05:00Z')).toEqual(['retries']);
    expect(await runAt('2026-12-13T10:06:00Z')).toEqual(['renewals']);
    expect(await runAt('2026-12-13T10:07:00Z')).toEqual(['sweep']);
  });
});

describe('AUD-05: each run leaves a receipt', () => {
  beforeEach(() => { receipts.length = 0; });

  it('one receipt per run, under the name the database expects', async () => {
    for (const at of ['00:32', '10:05', '10:06', '10:07']) await runAt(`2026-12-13T${at}:00Z`);
    expect(receipts).toEqual([['payments_reconcile', true], ['payments_webhook_retries', true], ['payments_renewals', true], ['payments_pending_sweep', true]]);
  });

  it('a job that fails is recorded as failed, and a receipt that can\'t be sent breaks nothing', async () => {
    const { sweepPending } = await import('./handler');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(sweepPending).mockRejectedValueOnce(new Error('boom'));
    await runAt('2026-12-13T10:07:00Z');
    expect(receipts).toEqual([['payments_pending_sweep', false]]);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('network'));
    await expect(runAt('2026-12-13T10:08:00Z')).resolves.toEqual(['sweep']);
    log.mockRestore();
  });
});

describe('A-03 runJob (also used by the Staging jobs workflow)', () => {
  it('resolves false and logs when the job fails, true when it works', async () => {
    const { runJob } = await import('./index');
    const { sweepPending } = await import('./handler');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(sweepPending).mockRejectedValueOnce(new Error('boom'));
    expect(await runJob('sweep', env as never)).toBe(false);
    expect(String(log.mock.calls[0]?.[0])).toContain('"job":"sweep"');
    expect(await runJob('sweep', env as never)).toBe(true);
    log.mockRestore();
  });
});
