// @vitest-environment node
// F-07 (#260), part 3: the health check fails (alerts) on a late, missing or failing job, an off
// ledger, or no answer at all, and passes only when everything is on time.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assess, ignoreTest, main } from './job-health.mjs';

const okLedger = { ok: true, missing_stats: 0, coin_mismatches: 0, xp_mismatches: 0, negative_stats: 0, negative_coin_ledger: 0 };
afterEach(() => vi.unstubAllGlobals());

describe('F-07 job health verdict', () => {
  it('passes only when no job is listed and the ledger is ok', () => {
    expect(assess({ jobs: [], ledger: okLedger })).toMatchObject({ ok: true, problems: [] });
  });
  it('alerts on a failing close (two failed runs in a row)', () => {
    const v = assess({ jobs: [{ job: 'wmt-close-due-days', state: 'failing' }], ledger: okLedger });
    expect(v.ok).toBe(false);
    expect(v.problems).toEqual(['job wmt-close-due-days: failing']);
  });
  it('alerts on a late or missing job', () => {
    expect(assess({ jobs: [{ job: 'wmt-queue-notifications', state: 'late' }, { job: 'wmt-expire-pardons', state: 'missing' }], ledger: okLedger }).problems)
      .toEqual(['job wmt-queue-notifications: late', 'job wmt-expire-pardons: missing']);
  });
  it('alerts on an off ledger, naming only the counts', () => {
    expect(assess({ jobs: [], ledger: { ...okLedger, ok: false, coin_mismatches: 2 } }).problems).toEqual(['ledger: off (coin_mismatches 2)']);
  });
  it('fails closed when either answer is missing', () => {
    expect(assess({ jobs: new Error('read_job_health: HTTP 503'), ledger: okLedger }).ok).toBe(false);
    expect(assess({ jobs: [], ledger: new Error('read_ledger_integrity: HTTP 500') }).ok).toBe(false);
    expect(assess({ jobs: null, ledger: okLedger }).ok).toBe(false);
  });
  it('leaves out only the jobs it was told to (staging Workers have no cron)', () => {
    const ignore = ignoreTest('notify_sender,payments_*');
    const v = assess({ jobs: [{ job: 'notify_sender', state: 'missing' }, { job: 'payments_renewals', state: 'missing' }, { job: 'wmt-close-due-days', state: 'failing' }], ledger: okLedger, ignore });
    expect(v.problems).toEqual(['job wmt-close-due-days: failing']);
    expect(v.ignored).toEqual(['notify_sender (missing)', 'payments_renewals (missing)']);
  });
});

describe('F-07 job health run', () => {
  const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service' };
  const answer = (jobs, ledger) => vi.stubGlobal('fetch', vi.fn(async (url) => {
    const body = String(url).endsWith('read_job_health') ? jobs : ledger;
    return body instanceof Response ? body : new Response(JSON.stringify(body));
  }));
  it('exits 1 for a failing job and 0 when all is well', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    answer([{ job: 'wmt-close-due-days', state: 'failing' }], okLedger);
    expect(await main(env)).toBe(1);
    answer([], okLedger);
    expect(await main(env)).toBe(0);
  });
  it('exits 1 when the database does not answer', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    answer(new Response('down', { status: 503 }), okLedger);
    expect(await main(env)).toBe(1);
  });
  it('refuses production unless the go-live switch is set', async () => {
    await expect(main({ ...env, SUPABASE_URL: 'https://hnrqxljywcecfucvtyrh.supabase.co' })).rejects.toThrow(/ALLOW_PRODUCTION/);
  });
});
