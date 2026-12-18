import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Hero, HoldButton, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  cancelMembership,
  CheckoutError,
  fetchExitQuote,
  fetchMembership,
  isPaymentsConfigured,
  membershipKey,
  naira,
  openPopup,
  paidUp,
  startCardUpdate,
  startCheckout,
  useMembership,
  verifyPayment,
  waitForActive,
  type CancelFailure,
  type ExitQuote,
  type Membership,
} from '../../lib/membership';
import { AskForMoreTime } from '../../components/extensions/AskForMoreTime';
import { useProfile } from '../../lib/you';
import s from './You.module.css';
import look from './Account.module.css';

/**
 * Membership (07 C19; PAY-02): what the member pays and until when, and Pay with Paystack Popup.
 * The membership starts only when Paystack's verified webhook reaches us (PAY-03): after Popup
 * says it's done we wait for the database, and closing Popup early changes nothing.
 * PAY-06: the next payment, and Cancel, which shows the early-exit charge (DEC-23) before the
 * member confirms; access runs to the end of the period. Change card is PAY-06 part 2.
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
  exempt: "Owners and admins of a Space don't pay a membership fee.",
  paused: 'Payments are paused for a little while. Nothing was charged. Please try again later.',
  checkout_open: 'Your payment is already opening. Finish it in the Paystack window, or try again in two minutes. Nothing extra was charged.',
  renewal_pending: "Your card renewal is being charged right now, so there's nothing to pay here. Check back in a few minutes.",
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
      // D-20: a renewal given more time is active with its period already over, until the new date.
      return { word: 'ACTIVE', line: sub.current_period_end && Date.parse(sub.current_period_end) < Date.now() && sub.next_charge_at
        ? `Next payment due ${date(sub.next_charge_at)}.` : `Paid until ${sub.current_period_end ? date(sub.current_period_end) : '—'}.` };
    case 'trialing':
      // MT-05: they were here before the Space had a price. Nothing is charged unless they pay.
      if (sub.under_notice && sub.trial_ends_at) return { word: 'FREE FOR NOW', line: `Free for you until ${date(sub.trial_ends_at)}. Then pay to stay, or leave below. You’re never charged unless you pay.` };
      return { word: 'FREE TRIAL', line: sub.trial_ends_at ? `Your trial ends on ${date(sub.trial_ends_at)}.` : 'Your free trial.' };
    case 'past_due':
      return { word: 'PAYMENT DUE', line: 'Pay to keep ticking.' };
    case 'blocked':
      return { word: 'OVERDUE', line: 'Ticking is paused until you pay.' };
    case 'paused':
      return { word: 'PAUSED', line: 'Your membership is paused.' };
    case 'cancelled': {
      const until = sub.current_period_end ?? sub.trial_ends_at;
      return { word: 'CANCELLED', line: until ? `Your access runs to ${date(until)}. No more payments.` : 'No more payments.' };
    }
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
  const timeZone = useProfile(userId).data?.time_zone ?? 'Africa/Lagos';
  const [phase, setPhase] = useState<Phase>('idle');
  // PAY-08 (audit, 6 Dec): after "Paystack says it's paid", keep checking (verify again and reload)
  // for up to 10 minutes instead of stopping after one try.
  const pending = useRef<{ reference: string; before: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const m = membership.data;
  // Dec-46: owners and admins never get a trial or a membership fee.
  const exempt = space.role === 'owner' || space.role === 'admin';
  const { word, line } = exempt ? { word: 'EXEMPT', line: '' } : statusOf(m);
  const canPay = !exempt && Boolean(m?.plan) && !paidUp(m?.subscription ?? null) && m?.subscription?.status !== 'cancelled';
  const busy = phase === 'starting' || phase === 'paying' || phase === 'confirming';

  // PAY-06: cancel, with the early-exit charge shown first.
  const [quote, setQuote] = useState<ExitQuote | null>(null);
  const [cancelPhase, setCancelPhase] = useState<'idle' | 'loading' | 'asking' | 'cancelling' | 'done'>('idle');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancellable = !exempt && Boolean(m?.subscription && ['active', 'trialing'].includes(m.subscription.status));

  async function askToCancel() {
    setCancelError(null);
    setCancelPhase('loading');
    try {
      const q = await fetchExitQuote(space.id);
      if (!q) throw new Error('nothing_to_cancel');
      setQuote(q);
      setCancelPhase('asking');
    } catch {
      setCancelError("We couldn't work out your early-exit charge just now. Check your connection and try again.");
      setCancelPhase('idle');
    }
  }

  async function confirmCancel() {
    if (!quote || !userId) return;
    setCancelError(null);
    setCancelPhase('cancelling');
    try {
      const done = await cancelMembership(space.id, quote.amount_kobo);
      setQuote(done);
      setCancelPhase('done');
      // Show it at once (no more payments), then read the database's copy.
      queryClient.setQueryData<Membership>(membershipKey(space.id, userId), (old) =>
        old?.subscription ? { ...old, subscription: { ...old.subscription, status: 'cancelled', next_charge_at: null } } : old,
      );
      void queryClient.invalidateQueries({ queryKey: membershipKey(space.id, userId) });
    } catch (e) {
      const reason = (e as { reason?: CancelFailure }).reason ?? 'other';
      if (reason === 'quote_changed') {
        // The day turned over while the screen was open: show the new charge.
        void askToCancel();
        setCancelError('Your early-exit charge has changed since this screen opened. Check the new amount before you confirm.');
        return;
      }
      setCancelError(
        reason === 'not_cancellable'
          ? 'Your last renewal is unpaid. Pay it, or speak to an admin, before you cancel.'
          : reason === 'payment_in_progress'
            ? 'You have a membership payment in progress. Finish or close your payment first, then cancel.'
          : reason === 'nothing_to_cancel'
            ? 'Your membership is already cancelled.'
            : "We couldn't cancel just now. Nothing has changed. Try again in a minute.",
      );
      setCancelPhase('asking');
    }
  }

  const [cardBusy, setCardBusy] = useState(false);
  const [cardNotice, setCardNotice] = useState<string | null>(null);
  async function changeCard() {
    setCardBusy(true);
    setCardNotice(null);
    setError(null);
    try {
      const { access_code, reference } = await startCardUpdate(space.id);
      const outcome = await openPopup(access_code);
      if (outcome === 'closed') { setCardNotice('Card not changed.'); return; }
      await verifyPayment(reference);
      const fresh = await membership.refetch();
      const last4 = fresh.data?.card?.last4;
      setCardNotice(last4 ? `Card saved. Your membership renews on the card ending ${last4}.` : 'Card saved. It may take a minute to show here.');
    } catch (e) {
      setError(FAILURE[e instanceof CheckoutError ? e.reason : 'server'] ?? FAILURE.server!);
    } finally {
      setCardBusy(false);
    }
  }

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
    pending.current = { reference, before };
    const now = await waitForActive(() => fetchMembership(space.id, userId), before);
    if (now) {
      queryClient.setQueryData(membershipKey(space.id, userId), now);
      setPhase('done');
    } else {
      void membership.refetch();
      setPhase('slow');
    }
  }

  useEffect(() => {
    if (phase !== 'slow' || !pending.current) return;
    const { reference } = pending.current;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > 10 * 60_000) { window.clearInterval(timer); return; }
      void verifyPayment(reference).then(() => membership.refetch());
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [phase, membership]);
  useEffect(() => {
    const now = membership.data?.subscription;
    if (phase === 'slow' && now?.status === 'active' && now.current_period_end !== (pending.current?.before ?? null)) setPhase('done');
  }, [phase, membership.data]);

  const sub = m?.subscription;
  const choosing = sub?.status === 'trialing' && Boolean(sub.under_notice);
  const renews = !exempt && !choosing && Boolean(sub && ['trialing', 'active', 'past_due', 'blocked'].includes(sub.status));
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
        <div className={`${s.heroBleed} ${look.hero}`}>
          {/* UI audit finding 31: plain words for owners and admins, and no price for someone who doesn't pay. */}
          <Hero
            label={exempt ? 'NO FEE FOR YOU' : `MEMBERSHIP · ${membership.isLoading ? '…' : word}`}
            value={exempt ? <span className={s.heroWords}>You don’t pay for WMT.</span> : m?.plan ? naira(m.plan.amount_kobo) : '…'}
            unit={!exempt && m?.plan ? ' a month' : undefined}
            line={exempt ? 'Owners and admins of a Space have no membership fee.' : line}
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

        {!exempt && sub?.status === 'active' && sub.next_charge_at && m?.plan && (
          <section className={`${s.section} ${look.card}`} aria-labelledby="next-h">
            <h2 id="next-h">Next payment</h2>
            <p className={s.help}>
              {naira(m.plan.amount_kobo)} on {longDate(sub.next_charge_at)}
              {m.card?.last4 ? `, from your card ending ${m.card.last4}.` : ". You'll get a link to pay the day before."}
            </p>
            {/* D-20: a renewal due within a week can be given more time by the owner. */}
            {Date.parse(sub.next_charge_at) - Date.now() <= 7 * 86_400_000 && (
              <AskForMoreTime kind="renewal" target={sub.id} deadline={sub.next_charge_at} timeZone={timeZone}
                onDecided={() => void membership.refetch()} />
            )}
          </section>
        )}
        {!exempt && sub?.status === 'past_due' && sub.grace_ends_at && (
          <AskForMoreTime kind="renewal" target={sub.id} deadline={sub.grace_ends_at} timeZone={timeZone}
            onDecided={() => void membership.refetch()} />
        )}

        <section className={`${s.section} ${look.card}`} aria-labelledby="card-h">
          <h2 id="card-h">Card</h2>
          {/* Only a membership that still renews says so; cancelled or ended says the card won't be charged
              again (Muheez's live test, 12 Dec), and Change card is hidden. */}
          <p className={s.help}>
            {m?.card?.last4
              ? `${m.card.card_brand ? m.card.card_brand[0]!.toUpperCase() + m.card.card_brand.slice(1) : 'Card'} ending ${m.card.last4}. ${
                  renews ? 'Your membership renews on it each month.' : "It won't be charged again."}`
              : 'No card saved yet.'}
          </p>
          {/* PAY-06 part 2 (Dec-54): Change card with a ₦50 card payment, which saves the new card for renewals. */}
          {renews && <>
            <p className={s.help}>Changing card takes a ₦50 card payment, which saves the new card.</p>
            <Button variant="secondary" disabled={cardBusy || !isPaymentsConfigured} onClick={() => void changeCard()}>
              {cardBusy ? 'Opening Paystack…' : m?.card?.last4 ? 'Change card' : 'Add a card'}
            </Button>
            {cardNotice && <p className={s.notice} role="status">{cardNotice}</p>}
          </>}
        </section>

        <section className={`${s.section} ${look.card}`} aria-labelledby="history-h">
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
            <p className={s.help}>No payments yet.</p>
          )}
        </section>

        {(cancellable || cancelPhase === 'done') && (
          <section className={`${s.section} ${look.card}`} aria-labelledby="cancel-h">
            <h2 id="cancel-h">Cancel membership</h2>
            {cancelPhase === 'done' && quote ? (
              <p className={s.notice} role="status">
                Cancelled. Your access runs to {longDate(quote.access_until)}, and nothing more will be charged to your card.
                {quote.amount_kobo > 0 &&
                  ` An admin will contact you about the early-exit charge of ${naira(quote.amount_kobo)} and ${quote.voice_notes} buddy voice note${quote.voice_notes === 1 ? '' : 's'}.`}
              </p>
            ) : cancelPhase === 'asking' || cancelPhase === 'cancelling' ? (
              quote && (
                <div className={`${s.exit} ${look.exit}`} role="group" aria-labelledby="exit-h">
                  <h3 id="exit-h" className={s.exitTitle}>
                    {quote.in_trial ? 'No early-exit charge' : `Early-exit charge: ${naira(quote.amount_kobo)}`}
                  </h3>
                  {quote.in_trial ? (
                    <p className={s.help}>{sub?.under_notice ? 'It’s still free for you' : 'You’re in your free trial'}, so there&apos;s nothing to pay. Your access ends on {longDate(quote.access_until)}.</p>
                  ) : (
                    <>
                      <p className={s.help}>
                        Leaving after your 10-day trial, before the end of your membership period, costs {naira(quote.fee_kobo)} for each day
                        left in the period, plus a buddy voice note for each day.
                      </p>
                      <ul className={s.payments}>
                        <li className={s.payment}>
                          <span>Days left in your period</span>
                          <span>{quote.days_remaining}</span>
                        </li>
                        <li className={s.payment}>
                          <span>
                            {naira(quote.fee_kobo)} × {quote.days_remaining}
                          </span>
                          <span>{naira(quote.amount_kobo)}</span>
                        </li>
                        <li className={s.payment}>
                          <span>Buddy voice notes</span>
                          <span>{quote.voice_notes}</span>
                        </li>
                      </ul>
                      <p className={s.help}>
                        Your access runs to {longDate(quote.access_until)}. No more membership payments are taken. An admin collects the
                        early-exit charge.
                      </p>
                    </>
                  )}
                  <div className={s.exitActions}>
                    <Button variant="secondary" disabled={cancelPhase === 'cancelling'} onClick={() => { setCancelPhase('idle'); setQuote(null); setCancelError(null); }}>
                      Keep my membership
                    </Button>
                    <HoldButton className={s.danger} disabled={cancelPhase === 'cancelling'} onConfirm={() => void confirmCancel()}>
                      {cancelPhase === 'cancelling' ? 'Cancelling…' : quote.amount_kobo > 0 ? `Cancel and owe ${naira(quote.amount_kobo)}` : 'Cancel membership'}
                    </HoldButton>
                  </div>
                </div>
              )
            ) : (
              <>
                <p className={s.help}>{choosing ? 'Leaving is free, and you keep your access until the date above.' : 'Your early-exit charge is shown before you confirm. Nothing changes until you do.'}</p>
                <Button variant="secondary" disabled={cancelPhase === 'loading'} onClick={() => void askToCancel()}>
                  {cancelPhase === 'loading' ? 'Working it out…' : 'Cancel membership'}
                </Button>
              </>
            )}
            {cancelError && (
              <p className={s.error} role="alert">
                {cancelError}
              </p>
            )}
          </section>
        )}
      </div>
    </>
  );
}
