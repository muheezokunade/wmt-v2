// @vitest-environment node
// AUD-05: the sender's every-minute run leaves a receipt, so the watchdog knows when sending stops or keeps failing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', SEND_ENABLED: 'true', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'k' };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function minute(claim: () => Response, more: object = {}) {
  const calls: Array<{ name: string; body: Record<string, unknown> }> = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    const name = url.split('/rpc/')[1]!;
    calls.push({ name, body: JSON.parse(init.body) as Record<string, unknown> });
    return name === 'claim_notification_batch' ? claim() : new Response(null, { status: 204 });
  }));
  const work: Promise<unknown>[] = [];
  await worker.scheduled({ cron: '* * * * *', scheduledTime: 0 }, { ...env, ...more } as never, { waitUntil: (p) => { work.push(p); } });
  await Promise.allSettled(work);
  return calls;
}

describe('AUD-05: the sender leaves a receipt', () => {
  it('after a run that worked, even with nothing to send, and after a dry run', async () => {
    for (const more of [{}, { SEND_ENABLED: 'false' }]) {
      const receipt = (await minute(() => Response.json([]), more)).filter((c) => c.name === 'record_job_run');
      expect(receipt.map((c) => [c.body.p_job, c.body.p_ok])).toEqual([['notify_sender', true]]);
    }
  });

  it('as failed when the run failed, and only once', async () => {
    const receipt = (await minute(() => new Response('', { status: 503 }))).filter((c) => c.name === 'record_job_run');
    expect(receipt.map((c) => [c.body.p_job, c.body.p_ok, c.body.p_error_code])).toEqual([['notify_sender', false, 'FAILED']]);
  });

  it('caps the claim at three devices plus claim and report, leaving room for the receipt', async () => {
    const claim = (await minute(() => Response.json([]))).find((c) => c.name === 'claim_notification_batch');
    expect(claim!.body).toEqual({ p_budget: 5 });
  });
});
