/**
 * PAY-04: renewals on the member's own date (07 C19; DEC-20). Every few minutes the Worker claims
 * the renewals that are due (claim_renewals opens a pending payment with our reference for each)
 * and charges the saved card with Paystack's charge_authorization. A refused charge is recorded
 * at once (renewal_failed: past_due, retried on day 1 and day 3, ticking blocked after day 5); a
 * successful one is applied by the verified webhook, like every other payment (PAY-03). A charge
 * Paystack is still processing is left to the webhook.
 *
 * PAY-08: a bank that wants the member there (an OTP, PIN, phone or birthday, a 3-D Secure page,
 * or paying at the bank) can't be finished by a charge in the background, and no webhook will come.
 * It is recorded as missed at once, so the member is told to renew from Membership, where Paystack
 * Popup can ask them for the code.
 */
import { rpc, type Env } from './backend';
import { queueAgeOf } from './handler';
import { batchSize, logJob } from './limits';

type Due = { subscription_id: string; reference: string; amount_kobo: number; currency: string; email: string; authorization_code: string };
type ChargeReply = { status?: boolean; message?: string; data?: { status?: string; gateway_response?: string } };

export type RenewalOutcome = 'charged' | 'failed' | 'pending' | 'needs_member';

/** Paystack's charge statuses that wait for the customer (charge_authorization can't answer them). */
const NEEDS_MEMBER: Record<string, string> = {
  send_otp: 'Your bank asked for a one-time code',
  send_pin: 'Your bank asked for your card PIN',
  send_phone: 'Your bank asked for your phone number',
  send_birthday: 'Your bank asked for your date of birth',
  send_address: 'Your bank asked for your address',
  open_url: 'Your bank asked you to approve the payment',
  pay_offline: 'Your bank asked you to approve the payment in its app',
};

export async function chargeRenewals(env: Env): Promise<RenewalOutcome[]> {
  const started = Date.now();
  const limit = batchSize('renewals', env);
  const queueAge = await queueAgeOf(env, 'renewals');
  const due = (await rpc<Due[]>(env, 'claim_renewals', { p_limit: limit })) ?? [];
  const outcomes: RenewalOutcome[] = [];
  for (const r of due) {
    let reply: ChargeReply = {};
    let ok = false;
    let code = 0;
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
      code = response.status;
      reply = (await response.json().catch(() => ({}))) as ChargeReply;
    } catch {
      // The network failed before Paystack answered: leave it pending; the webhook or the next
      // day's claim settles it (a pending payment isn't claimed again for a day).
      outcomes.push('pending');
      continue;
    }
    const status = reply.data?.status;
    // RENEWAL-OUTAGE (audit, 25 Dec): Paystack busy (429) or down (5xx) with no charge status says nothing about the card. Like a
    // network failure, it stays pending: the webhook or the next day's claim settles it, and nobody is told their payment failed.
    if (!status && (code === 429 || code >= 500)) {
      outcomes.push('pending');
      continue;
    }
    if (status === 'success') {
      outcomes.push('charged');
    } else if (status && NEEDS_MEMBER[status]) {
      await rpc(env, 'renewal_failed', { p_reference: r.reference, p_reason: `needs_member: ${NEEDS_MEMBER[status]}` });
      outcomes.push('needs_member');
    } else if (!ok || reply.status === false || status === 'failed' || status === 'abandoned' || status === 'reversed') {
      const reason = reply.data?.gateway_response ?? reply.message ?? `HTTP error`;
      await rpc(env, 'renewal_failed', { p_reference: r.reference, p_reason: reason });
      outcomes.push('failed');
    } else {
      outcomes.push('pending');
    }
  }
  logJob({ job: 'renewals', limit, claimed: due.length, queue_age_s: queueAge, ms: Date.now() - started });
  return outcomes;
}
