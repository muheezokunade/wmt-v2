// F-09 (provider side): list Paystack TEST-mode transactions for a window, for the read-only
// comparison in f09-reconcile.sql. Staging proof only (staging-proofs.yml, proof f09-paystack).
//
// Refuses any key that isn't a Paystack test secret key, and stops if Paystack ever returns a
// live-mode transaction. Keeps only what the comparison needs (reference, status, amount, currency,
// paid_at): no customer, card or authorization details leave this script. Never prints the key.
//
//   PAYSTACK_SECRET_KEY=… HOURS=48 node scripts/staging/proofs/f09-paystack-list.mjs > f09-paystack.json

const PER_PAGE = 100;
const MAX_PAGES = 50;

/** Throws unless the key is a Paystack test secret key. */
export function assertTestKey(key) {
  if (typeof key !== 'string' || !key.startsWith('sk_test_')) {
    throw new Error('F-09 runs on Paystack test mode only: PAYSTACK_SECRET_KEY must be a test secret key (sk_test_).');
  }
}

/** Every transaction Paystack lists for [from, to), page by page, reduced to the compared fields. */
export async function listTransactions({ key, from, to, fetchImpl = fetch }) {
  assertTestKey(key);
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ perPage: String(PER_PAGE), page: String(page), from: from.toISOString(), to: to.toISOString() });
    const response = await fetchImpl(`https://api.paystack.co/transaction?${params.toString()}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!response.ok) throw new Error(`Paystack list: HTTP ${response.status}`);
    const body = await response.json();
    const data = Array.isArray(body?.data) ? body.data : [];
    for (const t of data) {
      if (t.domain && t.domain !== 'test') throw new Error('Paystack returned a live-mode transaction; stopping.');
      all.push({ reference: t.reference ?? null, status: t.status ?? null, amount: t.amount ?? null, currency: t.currency ?? null, paid_at: t.paid_at ?? null });
    }
    if (data.length === 0 || page >= (body?.meta?.pageCount ?? 1)) break;
  }
  return all;
}

async function main() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  assertTestKey(key);
  const hours = Number(process.env.HOURS ?? '48');
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 31) throw new Error('HOURS must be between 1 and 744.');
  const to = new Date();
  const from = new Date(to.getTime() - hours * 3600 * 1000);
  const txs = await listTransactions({ key, from, to });
  process.stdout.write(JSON.stringify({ from: from.toISOString(), to: to.toISOString(), transactions: txs }));
  console.error(`F-09: Paystack test mode listed ${txs.length} transaction(s) from ${from.toISOString()} to ${to.toISOString()}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => { console.error(`::error::${error.message}`); process.exit(1); });
}
