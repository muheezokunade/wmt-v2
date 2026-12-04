import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Hero, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  CheckoutError,
  fetchMembership,
  isPaymentsConfigured,
  membershipKey,
  naira,
  openPopup,
  paidUp,
  startCheckout,
  useMembership,
  verifyPayment,
  waitForActive,
  type Membership,
} from '../../lib/membership';
import s from './You.module.css';

/**
 * Membership (07 C19; PAY-02): what the member pays and until when, and Pay with Paystack Popup.
 * The membership starts only when Paystack's verified webhook reaches us (PAY-03): after Popup
 * says it's done we wait for the database, and closing Popup early changes nothing.
 * Change card, pause and cancel come with PAY-05 and PAY-06.
 */

const date = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
const longDate = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

type Phase = 'idle' | 'starting' | 'paying' | 'confirming' | 'done' | 'closed' | 'slow';

const FAILURE: Record<string, string> = {
  unavailable: "Payments aren't switched on in this version of the app yet.",
  not_signed_in: 'Your sign-in has expired. Sign in again, then pay.',
  not_allowed: "You're not an active member of this Space, so there's nothing to pay here.",
  already_paid: "You're already paid up for more than a week. Nothing to pay now.",
  network: "We couldn't reach the payment service. Check your connection and try again.",
  server: "Paystack couldn't start the payment just now. Nothing was charged. Try again in a minute.",
  popup: "Paystack's payment window couldn't open. Check your connection and try again.",
};

/** The hero's CAPS status and the line under the price. */
function statusOf(m: Membership | undefined): { word: string; line: string } {
  const sub = m?.subscription;
  if (!sub) return { word: 'NOT PAID YET', line: m?.plan ? `${m.plan.trial_days} days free from your first check-in, then monthly.` : '' };
  switch (sub.status) {
    case 'active':
      return { word: 'ACTIVE', line: `Paid until ${sub.current_period_end ? date(sub.current_period_end) : '—'}.` };
    case 'trialing':
      return { word: 'FREE TRIAL', line: sub.trial_ends_at ? `Your trial ends on ${date(sub.trial_ends_at)}.` : 'Your free trial.' };
    case 'past_due':
      return { word: 'PAYMENT DUE', line: 'Pay to keep ticking.' };
    case 'blocked':
      return { word: 'OVERDUE', line: 'Ticking is paused until you pay.' };
    case 'paused':
      return { word: 'PAUSED', line: 'Your membership is paused.' };
    default:
      return { word: 'NOT ACTIVE', line: '' };
  }
}

export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const queryClient = useQueryClient();
  const membership = useMembership(space.id, userId);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);

  const m = membership.data;
  const { word, line } = statusOf(m);
  const canPay = Boolean(m?.plan) && !paidUp(m?.subscription ?? null);
  const busy = phase === 'starting' || phase === 'paying' || phase === 'confirming';

  async function pay() {
    if (!userId || !m) return;
    setError(null);
    setPhase('starting');
    let access: string;
    let reference: string;
    try {
      ({ access_code: access, reference } = await startCheckout(space.id));
    } catch (e) {
      setError(FAILURE[e instanceof CheckoutError ? e.reason : 'server'] ?? FAILURE.server!);
      setPhase('idle');
      return;
    }
    setPhase('paying');
    let outcome: 'paid' | 'closed';
    try {
      outcome = await openPopup(access);
    } catch {
      setError(FAILURE.popup!);
      setPhase('idle');
      return;
    }
    if (outcome === 'closed') {
      setPhase('closed');
      return;
    }
    setPhase('confirming');
    // PAY-08: ask the Worker to verify with Paystack now, rather than wait for the webhook.
    await verifyPayment(reference);
    const before = m.subscription?.status === 'active' ? m.subscription.current_period_end : null;
    const now = await waitForActive(() => fetchMembership(space.id, userId), before);
    if (now) {
      queryClient.setQueryData(membershipKey(space.id, userId), now);
      setPhase('done');
    } else {
      void membership.refetch();
      setPhase('slow');
    }
  }

  const sub = m?.subscription;
  const notice =
    phase === 'starting'
      ? 'Opening Paystack…'
      : phase === 'paying'
        ? 'Finish paying in the Paystack window.'
        : phase === 'confirming'
          ? 'Confirming your payment with Paystack…'
          : phase === 'done'
            ? `Payment received. You're a member until ${sub?.current_period_end ? longDate(sub.current_period_end) : 'next month'}.`
            : phase === 'closed'
              ? "Payment not finished, so nothing has changed. Pay whenever you're ready."
              : phase === 'slow'
                ? "Paystack says it's paid. We're still waiting for its confirmation; this page shows it as soon as it arrives."
                : null;

  return (
    <>
      <SubHeader title="Membership" subline="Plan, payments and receipts" backTo="/you" />
      <div className={s.body}>
        <div className={s.heroBleed}>
          <Hero
            label={`MEMBERSHIP · ${membership.isLoading ? '…' : word}`}
            value={m?.plan ? naira(m.plan.amount_kobo) : '…'}
            unit={m?.plan ? ' a month' : undefined}
            line={line}
            tint="neutral"
          >
            {canPay && m?.plan && (
              <Button block disabled={busy || !isPaymentsConfigured} onClick={() => void pay()}>
                {busy ? 'Paying…' : `Pay ${naira(m.plan.amount_kobo)}`}
              </Button>
            )}
          </Hero>
        </div>

        {!isPaymentsConfigured && canPay && <p className={s.help}>{FAILURE.unavailable}</p>}
        {notice && (
          <p className={s.notice} role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {membership.isError && (
          <p className={s.error} role="alert">
            We couldn&apos;t load your membership. Check your connection and try again.
          </p>
        )}

        <section className={s.section} aria-labelledby="card-h">
          <h2 id="card-h">Card</h2>
          <p className={s.help}>
            {m?.card?.last4
              ? `${m.card.card_brand ? m.card.card_brand[0]!.toUpperCase() + m.card.card_brand.slice(1) : 'Card'} ending ${m.card.last4}. Your membership renews on it each month.`
              : 'No card saved yet. Paying by card saves it for renewals; Paystack keeps the card, we keep only the last four digits.'}
          </p>
        </section>

        <section className={s.section} aria-labelledby="history-h">
          <h2 id="history-h">Payments</h2>
          {m?.payments.length ? (
            <ul className={s.payments}>
              {m.payments.map((p) => (
                <li key={p.id} className={s.payment}>
                  <span>{p.paid_at ? longDate(p.paid_at) : '—'}</span>
                  <span>{naira(p.amount_kobo)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.help}>Your payments and receipts show here.</p>
          )}
        </section>

        <p className={s.help}>Donations for missed days are separate from your membership and go to charity, not to WMT.</p>
      </div>
    </>
  );
}
