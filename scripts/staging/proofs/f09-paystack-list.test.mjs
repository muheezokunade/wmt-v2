// F-09: the staging lister for Paystack test mode. Network-free: fetch is faked.
import { describe, expect, it } from 'vitest';
import { assertTestKey, listTransactions } from './f09-paystack-list.mjs';

// Placeholders built at run time, so they never look like real keys to the secret scanner.
const TEST_KEY = 'sk_' + 'test_' + '0'.repeat(40);
const LIVE_KEY = 'sk_' + 'live_' + '0'.repeat(40);

function fakeFetch(pages) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, auth: init?.headers?.Authorization });
    const page = Number(new URL(url).searchParams.get('page'));
    return { ok: true, json: async () => pages[page - 1] ?? { data: [], meta: { pageCount: pages.length } } };
  };
  return { impl, calls };
}
const window = { from: new Date('2027-04-09T00:00:00Z'), to: new Date('2027-04-11T00:00:00Z') };

describe('F-09: Paystack test-mode lister', () => {
  it('refuses anything that is not a test secret key, before any request', async () => {
    for (const key of [LIVE_KEY, '', undefined, 'pk_' + 'test_' + '0'.repeat(40)]) {
      expect(() => assertTestKey(key)).toThrow(/test mode only/);
      const { impl, calls } = fakeFetch([]);
      await expect(listTransactions({ key, ...window, fetchImpl: impl })).rejects.toThrow(/test mode only/);
      expect(calls).toHaveLength(0);
    }
  });

  it('pages through the window and keeps only the compared fields', async () => {
    const tx = (reference, status) => ({ reference, status, amount: 500000, currency: 'NGN', paid_at: '2027-04-10T10:00:00Z', domain: 'test',
      customer: { email: 'someone@example.test' }, authorization: { last4: '4081' } });
    const { impl, calls } = fakeFetch([
      { data: [tx('wmt_a', 'success'), tx('wmt_b', 'reversed')], meta: { pageCount: 2 } },
      { data: [tx('wmt_c', 'failed')], meta: { pageCount: 2 } },
    ]);
    const out = await listTransactions({ key: TEST_KEY, ...window, fetchImpl: impl });
    expect(calls).toHaveLength(2);
    expect(new URL(calls[0].url).searchParams.get('from')).toBe('2027-04-09T00:00:00.000Z');
    expect(out.map((t) => `${t.reference}:${t.status}`)).toEqual(['wmt_a:success', 'wmt_b:reversed', 'wmt_c:failed']);
    expect(Object.keys(out[0]).sort()).toEqual(['amount', 'currency', 'paid_at', 'reference', 'status']);
  });

  it('stops if Paystack returns a live-mode transaction', async () => {
    const { impl } = fakeFetch([{ data: [{ reference: 'x', status: 'success', domain: 'live' }], meta: { pageCount: 1 } }]);
    await expect(listTransactions({ key: TEST_KEY, ...window, fetchImpl: impl })).rejects.toThrow(/live-mode/);
  });
});
