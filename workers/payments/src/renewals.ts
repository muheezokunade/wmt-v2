/**
 * PAY-04: renewals on the member's own date (07 C19; DEC-20). Every few minutes the Worker claims
 * the renewals that are due (claim_renewals opens a pending payment with our reference for each)
 * and charges the saved card with Paystack's charge_authorization. A refused charge is recorded
 * at once (renewal_failed: past_due, retried on day 1 and day 3, ticking blocked after day 5); a
 * successful one is applied by the verified webhook, like every other payment (PAY-03). A charge
 * Paystack is still processing is left to the webhook.
 */
import { rpc, type Env } from './handler';

type Due = { subscription_id: string; reference: string; amount_kobo: number; currency: string; email: string; authorization_code: string };
type ChargeReply = { status?: boolean; message?: string; data?: { status?: string; gateway_response?: string } };

export type RenewalOutcome = 'charged' | 'failed' | 'pending';

export async function chargeRenewals(env: Env): Promise<RenewalOutcome[]> {
  const due = (await rpc<Due[]>(env, 'claim_renewals', { p_limit: 20 })) ?? [];
  const outcomes: RenewalOutcome[] = [];
  for (const r of due) {
    let reply: ChargeReply = {};
    let ok = false;
    try {
      const response = await fetch('https://api.paystack.co/transaction/charge_authorization', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorization_code: r.authorization_code,
          email: r.email,
          amount: String(r.amount_kobo),
          currency: r.currency,
          reference: r.reference,
          metadata: { kind: 'membership_renewal', subscription_id: r.subscription_id },
        }),
      });
      ok = response.ok;
      reply = (await response.json().catch(() => ({}))) as ChargeReply;
    } catch {
      // The network failed before Paystack answered: leave it pending; the webhook or the next
      // day's claim settles it (a pending payment isn't claimed again for a day).
      outcomes.push('pending');
      continue;
    }
    const status = reply.data?.status;
    if (status === 'success') {
      outcomes.push('charged');
    } else if (!ok || reply.status === false || status === 'failed' || status === 'abandoned' || status === 'reversed') {
      const reason = reply.data?.gateway_response ?? reply.message ?? `HTTP error`;
      await rpc(env, 'renewal_failed', { p_reference: r.reference, p_reason: reason });
      outcomes.push('failed');
    } else {
      outcomes.push('pending');
    }
  }
  return outcomes;
}
