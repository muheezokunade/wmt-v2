/**
 * MT-03: paying a Space's owner what the platform owes them, with Paystack transfers. Test mode only, and off unless
 * platform_flags.owner_payouts is on (the database decides).
 *
 *   POST /v1/payouts/account   { space, bank_code, account_number }   the Space's owner sets their bank account
 *   POST /v1/payouts/send      { payout }                             an approver on platform_staff sends an approved payout
 *
 * Both need the second sign-in step. The full account number goes to Paystack and nowhere else: it is never logged,
 * stored or sent back. A transfer has one reference for its whole life, and the payout is marked as being sent before
 * Paystack is asked; after a timeout the transfer is looked up by that reference, never started again.
 */
import { passedSecondStep } from './adminRefund';
import { allowedOrigin, checkUser, cors, notSignedIn, reply, UUID } from './checkout';
import { rpc, type Env } from './backend';

type Answer<T> = { ok: boolean; status: number; message: string; data: T | null };
type Claim = { reference: string; amount_kobo: number; currency: string; recipient: string; again: boolean };
type Transfer = { reference?: string; amount?: number; currency?: string; status?: string; transfer_code?: string; reason?: string; domain?: string };

const TRANSFER_REFERENCE = /^wmt_pay_[0-9a-f]{32}$/;

async function paystack<T>(env: Env, path: string, body?: Record<string, unknown>): Promise<Answer<T>> {
  const response = await fetch('https://api.paystack.co' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + env.PAYSTACK_SECRET_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response) return { ok: false, status: 0, message: 'unreachable', data: null };
  const answer = (await response.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  return { ok: response.ok && answer?.status === true, status: response.status, message: String(answer?.message ?? '').slice(0, 200), data: answer?.data ?? null };
}

/** The database's own refusals, as the answer the app gets. Anything else is a 502: nothing was decided. */
const REFUSED: Record<string, number> = {
  not_allowed: 403, payouts_off: 503, payout_open: 409, payout_not_found: 404, payout_not_approved: 409, payout_changed: 409,
  no_account: 409, account_too_new: 409,
};
function refusal(error: unknown, origin: string | null): Response {
  const message = error instanceof Error ? error.message : '';
  const reason = Object.keys(REFUSED).find((key) => message.includes(`"${key}"`) || message.endsWith(key));
  if (reason) return reply(REFUSED[reason] as number, { error: reason }, origin);
  console.error(JSON.stringify({ event: 'payout_failed', message: message.slice(0, 80) }));
  return reply(502, { error: 'payout_unavailable' }, origin);
}

async function caller(request: Request, env: Env, path: string): Promise<{ answer: Response } | { origin: string; user: string; form: Record<string, unknown> }> {
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return { answer: new Response(null, { status: origin ? 204 : 403, headers: cors(origin) }) };
  if (!origin) return { answer: reply(403, { error: 'origin_not_allowed' }, null) };
  if (!env.PAYSTACK_SECRET_KEY.startsWith('sk_test_')) return { answer: reply(503, { error: 'test_mode_only' }, origin) };
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return { answer: reply(401, { error: 'not_signed_in' }, origin) };
  const check = await checkUser(env, token);
  if (!check.user) return { answer: notSignedIn(check, path, origin) };
  if (!passedSecondStep(token, check.user.id)) return { answer: reply(403, { error: 'second_step_required' }, origin) };
  const form = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!form || typeof form !== 'object') return { answer: reply(400, { error: 'bad_request' }, origin) };
  return { origin, user: check.user.id, form };
}

export async function payoutAccount(request: Request, env: Env): Promise<Response> {
  const who = await caller(request, env, '/v1/payouts/account');
  if ('answer' in who) return who.answer;
  const { origin, user, form } = who;
  const { space, bank_code: bank, account_number: account } = form;
  if (typeof space !== 'string' || !UUID.test(space) || typeof bank !== 'string' || !/^[0-9]{3,6}$/.test(bank) || typeof account !== 'string' || !/^[0-9]{10}$/.test(account)) {
    return reply(400, { error: 'bad_account' }, origin);
  }
  // The database first: only this Space's owner, with payouts on, can make us ask Paystack anything.
  try { await rpc<null>(env, 'check_payout_account', { p_space: space, p_actor: user }); } catch (error) { return refusal(error, origin); }
  // Whose account it is comes from the bank, so a wrong number shows up as someone else's name.
  const resolved = await paystack<{ account_name?: string }>(env, `/bank/resolve?account_number=${account}&bank_code=${bank}`);
  if (!resolved.ok || !resolved.data?.account_name) return reply(resolved.status === 0 || resolved.status >= 500 ? 502 : 422, { error: resolved.status === 0 || resolved.status >= 500 ? 'bank_unreachable' : 'account_not_found' }, origin);
  const made = await paystack<{ recipient_code?: string; details?: { bank_name?: string } }>(env, '/transferrecipient', {
    type: 'nuban', name: resolved.data.account_name, account_number: account, bank_code: bank, currency: 'NGN',
  });
  if (!made.ok || !made.data?.recipient_code) return reply(502, { error: 'bank_unreachable' }, origin);
  try {
    const usableFrom = await rpc<string>(env, 'save_payout_account', {
      p_space: space, p_actor: user, p_bank_name: made.data.details?.bank_name ?? 'Bank ' + bank, p_account_name: resolved.data.account_name,
      p_last4: account.slice(-4), p_recipient: made.data.recipient_code,
    });
    return reply(200, { account_name: resolved.data.account_name, last4: account.slice(-4), usable_from: usableFrom }, origin);
  } catch (error) { return refusal(error, origin); }
}

/** Asks Paystack what became of a transfer, and records it. */
export async function settleTransfer(env: Env, reference: string): Promise<string> {
  if (!TRANSFER_REFERENCE.test(reference)) return 'ignored';
  const found = await paystack<Transfer>(env, '/transfer/verify/' + reference);
  if (found.status === 404 || (found.status === 400 && /not found/i.test(found.message))) return 'not_found';
  if (!found.ok || !found.data || found.data.reference !== reference) return 'verify_failed';
  return rpc<string>(env, 'record_payout_result', {
    p_reference: reference, p_status: found.data.status ?? '', p_amount_kobo: found.data.amount ?? null, p_transfer_code: found.data.transfer_code ?? null,
    p_detail: found.data.reason ?? null,
  });
}

export async function sendPayout(request: Request, env: Env): Promise<Response> {
  const who = await caller(request, env, '/v1/payouts/send');
  if ('answer' in who) return who.answer;
  const { origin, user, form } = who;
  if (typeof form.payout !== 'string' || !UUID.test(form.payout)) return reply(400, { error: 'bad_request' }, origin);
  let claim: Claim;
  try {
    claim = await rpc<Claim>(env, 'claim_payout', { p_payout: form.payout, p_actor: user });
  } catch (error) { return refusal(error, origin); }
  try {
    // Sent before, perhaps: find out. Only when Paystack has never heard of it is it started, with the same reference,
    // which Paystack takes once.
    let outcome = claim.again ? await settleTransfer(env, claim.reference) : 'not_found';
    if (outcome === 'not_found') {
      const started = await paystack<Transfer>(env, '/transfer', {
        source: 'balance', amount: claim.amount_kobo, currency: claim.currency, recipient: claim.recipient, reference: claim.reference, reason: 'WMT payout',
      });
      // Refused outright (not a timeout, not a "this reference exists"): there is no transfer, so it goes back to owed.
      if (!started.ok && started.status >= 400 && started.status < 500 && !/reference/i.test(started.message) && (await settleTransfer(env, claim.reference)) === 'not_found') {
        await rpc<string>(env, 'record_payout_result', { p_reference: claim.reference, p_status: 'failed', p_amount_kobo: claim.amount_kobo, p_transfer_code: null, p_detail: started.message });
        return reply(409, { error: 'transfer_refused' }, origin);
      }
      outcome = await settleTransfer(env, claim.reference);
    }
    // Still unknown: it stays "sending". The webhook, or sending it again, finds out.
    return reply(202, { status: outcome === 'applied' || outcome === 'already' ? 'settled' : 'sending' }, origin);
  } catch (error) { return refusal(error, origin); }
}
