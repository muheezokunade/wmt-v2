// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './handler';
import { reconcile } from './reconcile';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };
afterEach(() => vi.unstubAllGlobals());

function fakes(pages: Array<Array<Record<string, unknown>>>, report: Record<string, unknown>) {
  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    calls.push({ url, body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined });
    if (url.startsWith('https://api.paystack.co/transaction?')) {
      const page = Number(new URL(url).searchParams.get('page'));
      return new Response(JSON.stringify({ status: true, data: pages[page - 1] ?? [], meta: { pageCount: pages.length } }));
    }
    return new Response(JSON.stringify(report));
  }));
  return calls;
}

const CLEAN = { ok: true, missing_in_wmt: [], missing_in_paystack: [], amount_mismatch: [] };

describe('nightly reconciliation (PAY-05)', () => {
  it('lists every page of the last two days at Paystack and sends only what the comparison needs', async () => {
    const tx = (ref: string) => ({ reference: ref, status: 'success', amount: 500000, currency: 'NGN', paid_at: '2027-03-10T10:00:00Z',
      customer: { email: 'someone@example.test' }, authorization: { last4: '4081' } });
    const calls = fakes([[tx('wmt_a'), tx('wmt_b')], [tx('wmt_c')]], CLEAN);
    const report = await reconcile(ENV, new Date('2027-03-11T00:30:00Z'));
    expect(report.ok).toBe(true);
    const lists = calls.filter((c) => c.url.startsWith('https://api.paystack.co'));
    expect(lists).toHaveLength(2);
    expect(new URL(lists[0]!.url).searchParams.get('from')).toBe('2027-03-09T00:30:00.000Z');
    const sent = calls.find((c) => c.url.endsWith('/rpc/reconcile_payments'))?.body as { p_from: string; p_to: string; p_paystack: unknown[] };
    expect(sent.p_from).toBe('2027-03-09T00:30:00.000Z');
    expect(sent.p_to).toBe('2027-03-11T00:30:00.000Z');
    expect(sent.p_paystack).toHaveLength(3);
    expect(JSON.stringify(sent.p_paystack)).not.toContain('someone@example.test');
    expect(JSON.stringify(sent.p_paystack)).not.toContain('4081');
  });

  it('warns when the report finds something', async () => {
    fakes([[]], { ok: false, missing_in_wmt: [{ reference: 'wmt_x' }], missing_in_paystack: [], amount_mismatch: [] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const report = await reconcile(ENV, new Date('2027-03-11T00:30:00Z'));
    expect(report.ok).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 missing here'));
    warn.mockRestore();
  });

  it('PAY-05: the warning names every kind of difference, also when the only one is a status or a duplicate', async () => {
    fakes([[]], { ...CLEAN, ok: false, status_mismatch: [{ reference: 'wmt_s' }], possible_duplicate: [{ reference: 'wmt_d1' }, { reference: 'wmt_d2' }] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await reconcile(ENV, new Date('2027-03-11T00:30:00Z'));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/1 status differences, 2 possible duplicates$/));
    warn.mockRestore();
  });

  it('fails loudly if Paystack can\'t be listed (no half report)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(reconcile(ENV)).rejects.toThrow('paystack list: HTTP 503');
  });
});
