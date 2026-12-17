/**
 * PAY-05: nightly reconciliation (01 Engineering Design 8.3). Lists Paystack's transactions for the
 * last two days and hands them to reconcile_payments, which compares them with our payments and
 * stores a report (missing on either side, different amounts or statuses, possible duplicates). Runs nightly at 00:32 UTC (src/index.ts jobAt, A-03).
 */
import { isStore, storeMissing } from './store';
import type { Env } from './backend';

const WINDOW_MS = 48 * 60 * 60 * 1000;
const PER_PAGE = 100;
const MAX_PAGES = 50;

type PaystackTx = { reference?: string; status?: string; amount?: number; currency?: string; paid_at?: string | null };

function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

/** Every Paystack transaction created in the window, page by page. */
export async function listPaystack(env: Env, from: Date, to: Date): Promise<PaystackTx[]> {
  const all: PaystackTx[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ perPage: String(PER_PAGE), page: String(page), from: from.toISOString(), to: to.toISOString() });
    const response = await fetch(`https://api.paystack.co/transaction?${params.toString()}`, {
      headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}` },
    });
    if (!response.ok) throw new Error(`paystack list: HTTP ${response.status}`);
    const body = (await response.json()) as { data?: PaystackTx[]; meta?: { pageCount?: number } };
    all.push(...(body.data ?? []));
    if (!body.data?.length || page >= (body.meta?.pageCount ?? 1)) break;
  }
  return all;
}

export type Report = { ok: boolean; missing_in_wmt: unknown[]; missing_in_paystack: unknown[]; amount_mismatch: unknown[];
  status_mismatch?: unknown[]; possible_duplicate?: unknown[] };

export async function reconcile(env: Env, now = new Date()): Promise<Report> {
  const to = now;
  const from = new Date(now.getTime() - WINDOW_MS);
  const everything = await listPaystack(env, from, to);
  // G-05b: the store's payments are orders, not memberships, so they are checked against those.
  const txs = everything.filter((t) => !isStore(t.reference ?? ''));
  const unexplained = await storeMissing(env, everything.flatMap((t) => (t.reference && isStore(t.reference) && t.status === 'success' ? [t.reference] : [])));
  if (unexplained) console.warn(`store reconciliation: ${unexplained} paid at Paystack with no paid order here`);
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/reconcile_payments`, {
    method: 'POST',
    headers: serviceHeaders(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify({
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      // Only what the comparison needs: no customer or card details leave Paystack's answer.
      p_paystack: txs.map((t) => ({ reference: t.reference, status: t.status, amount: t.amount, currency: t.currency, paid_at: t.paid_at })),
    }),
  });
  if (!response.ok) throw new Error(`reconcile_payments: HTTP ${response.status}`);
  const report = (await response.json()) as Report;
  if (!report.ok) {
    console.warn(
      `payments reconciliation: ${report.missing_in_wmt.length} missing here, ${report.missing_in_paystack.length} missing at Paystack, ` +
        `${report.amount_mismatch.length} amount mismatches, ${report.status_mismatch?.length ?? 0} status differences, ` +
        `${report.possible_duplicate?.length ?? 0} possible duplicates`,
    );
  }
  return report;
}
