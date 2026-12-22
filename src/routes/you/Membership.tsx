import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, Hero, HoldButton, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  cancelMembership,
  CheckoutError,
  chooseNextPlan,
  fetchExitQuote,
  fetchMembership,
  isPaymentsConfigured,
  membershipKey,
  naira,
  openPopup,
  paidUp,
  planChoicesKey,
  planName,
  startCardUpdate,
  startCheckout,
  useMembership,
  usePlanChoices,
  verifyPayment,
  waitForActive,
  type CancelFailure,
  type ExitQuote,
  type Membership,
  type NextPlanFailure,
  type PlanOption,
} from '../../lib/membership';
import { PlanPicker } from './PlanPicker';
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
  not_allowed: "You're not an active member of this group, so there's nothing to pay here.",
  already_paid: "You're already paid up for more than a week. Nothing to pay now.",
  exempt: "Owners and admins of a group don't pay a membership fee.",
  paused: 'Payments are paused for a little while. Nothing was charged. Please try again later.',
  checkout_open: 'Your payment is already opening. Finish it in the Paystack window, or try again in two minutes. Nothing extra was charged.',
  renewal_pending: "Your card renewal is being charged right now, so there's nothing to pay here. Check back in a few minutes.",
  network: "We couldn't reach the payment service. Check your connection and try again.",
  server: "Paystack couldn't start the payment just now. Nothing was charged. Try again in a minute.",
  popup: "Paystack's payment window couldn't open. Check your connection and try again.",
  plan: "That plan can't be chosen right now. Nothing was charged. Reload the page and choose again.",
};

/** PLANS-01: "a month", or "for 12 months". */
const per = (plan: { months: number }) => (plan.months === 1 ? ' a month' : ` for ${plan.months} months`);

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
  // PLANS-01: switched off (long_plans), this page is exactly as it was.
  const choices = usePlanChoices(space.id, userId).data;
  const plansOn = !exempt && Boolean(choices?.on) && (choices?.plans.length ?? 0) > 1;
  const monthly = choices?.plans.find((plan) => plan.months === 1) ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const { word, line } = exempt ? { word: 'EXEMPT', line: '' } : statusOf(m);
  const canPay = !exempt && Boolean(m?.plan) && !paidUp(m?.subscription ?? null) && m?.subscription?.status !== 'cancelled';
  // Her first payment (after the trial, or on joining) is where she chooses; after that it's her plan, or the longer
  // one she moves to from her next payment.
  const choosing = plansOn && canPay && Boolean(choices?.first_payment);
  const chosen: PlanOption | null = choosing ? choices!.plans.find((plan) => plan.id === (picked ?? choices!.mine?.id ?? monthly?.id)) ?? null : null;
  const owed: { months: number; amount_kobo: number } | null =
    chosen ?? (plansOn ? choices?.next ?? choices?.mine ?? null : null) ?? (m?.plan ? { months: 1, amount_kobo: m.plan.amount_kobo } : null);
  const busy = phase === 'starting' || phase === 'paying' || phase === 'confirming';

  // PAY-06: cancel, with the early-exit charge shown first.
  const [quote, setQuote] = useState<ExitQuote | null>(null);
  const [cancelPhase, setCancelPhase] = useState<'idle' | 'loading' | 'asking' | 'cancelling' | 'done'>('idle');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancellable = !exempt && Boolean(m?.subscription && ['active', 'trialing'].includes(m.subscription.status));
  // PLANS-01: a 3, 6 or 12-month plan has no early-exit charge (Muheez, option B).
  const longExit = Boolean(quote && !quote.in_trial && (quote.plan_months ?? 1) > 1);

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
      ({ access_code: access, reference } = await (chosen ? startCheckout(space.id, fetch, '/v1/checkout', chosen.id) : startCheckout(space.id)));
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
    void queryClient.invalidateQueries({ queryKey: planChoicesKey(space.id, userId) });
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
  const underNotice = sub?.status === 'trialing' && Boolean(sub.under_notice);
  const renews = !exempt && !underNotice && Boolean(sub && ['trialing', 'active', 'past_due', 'blocked'].includes(sub.status));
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

  // Never "Not paid yet", "No card" or "No payments" when we couldn't read them.
  if (!exempt && notLoaded(membership)) {
    return (
      <>
        <SubHeader title="Membership" subline="Plan, payments and receipts" backTo="/you" />
        <div className={s.body}><LoadError what="your membership" reads={[membership]} /></div>
      </>
    );
  }

  return (
    <>
      <SubHeader title="Membership" subline="Plan, payments and receipts" backTo="/you" />
      <div className={s.body}>
        <div className={`${s.heroBleed} ${look.hero}`}>
          {/* UI audit finding 31: plain words for owners and admins, and no price for someone who doesn't pay. */}
          <Hero
            label={exempt ? 'NO FEE FOR YOU' : `MEMBERSHIP · ${membership.isLoading ? '…' : word}`}
            value={exempt ? <span className={s.heroWords}>You don’t pay for WMT.</span>
              : plansOn && (chosen ?? choices?.mine) ? naira((chosen ?? choices!.mine)!.amount_kobo) : m?.plan ? naira(m.plan.amount_kobo) : '…'}
            unit={exempt ? undefined : plansOn && (chosen ?? choices?.mine) ? ((chosen ?? choices!.mine)!.months === 1 ? ' a month' : undefined)
              : m?.plan ? ' a month' : undefined}
            line={exempt ? 'Owners and admins of a group have no membership fee.'
              : plansOn && (chosen ?? choices?.mine) && (chosen ?? choices!.mine)!.months > 1 ? `For ${(chosen ?? choices!.mine)!.months} months. ${line}` : line}
            tint="neutral"
          >
            {!choosing && canPay && m?.plan && owed && (
              <Button block disabled={busy || !isPaymentsConfigured} onClick={() => void pay()}>
                {busy ? 'Paying…' : `Pay ${naira(owed.amount_kobo)}`}
              </Button>
            )}
          </Hero>
        </div>

        {/* PLANS-01: the choice sits below the hero, off the sky, with its Pay button under it. */}
        {choosing && monthly && owed && (
          <section className={`${s.section} ${look.card}`} aria-labelledby="choose-h">
            <h2 id="choose-h">Choose your plan</h2>
            <PlanPicker legend="Choose your plan" plans={choices!.plans} monthlyKobo={monthly.amount_kobo}
              value={chosen?.id ?? null} onChange={setPicked} disabled={busy} quietLegend />
            {/* PLANS-UI: one strong Pay button for the chosen amount, its reason beside it when it can't be used,
                and the fine print in one calm line under it. */}
            <div className={`${s.actions} ${s.payChoice}`}>
              <Button block disabled={busy || !isPaymentsConfigured} onClick={() => void pay()}>
                {busy ? 'Paying…' : `Pay ${naira(owed.amount_kobo)}`}
              </Button>
              {!isPaymentsConfigured && <p className={s.payOff}>{FAILURE.unavailable}</p>}
              <p className={s.finePrint}>Free trial first. Leaving early isn&apos;t refunded.</p>
            </div>
          </section>
        )}
        {!isPaymentsConfigured && canPay && !choosing && <p className={s.help}>{FAILURE.unavailable}</p>}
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

        {!exempt && sub?.status === 'active' && sub.next_charge_at && m?.plan && owed && (
          <section className={`${s.section} ${look.card}`} aria-labelledby="next-h">
            <h2 id="next-h">Next payment</h2>
            <p className={s.help}>
              {naira(owed.amount_kobo)}{plansOn && choices?.next ? ` for ${planName(choices.next.months).toLowerCase()}` : ''} on {longDate(sub.next_charge_at)}
              {m.card?.last4 ? `, from your card ending ${m.card.last4}.` : ". You'll get a link to pay the day before."}
            </p>
            {/* D-20: a renewal due within a week can be given more time by the owner. */}
            {Date.parse(sub.next_charge_at) - Date.now() <= 7 * 86_400_000 && (
              <AskForMoreTime kind="renewal" target={sub.id} deadline={sub.next_charge_at} timeZone={timeZone}
                onDecided={() => void membership.refetch()} />
            )}
          </section>
        )}
        {plansOn && !choices?.first_payment && choices?.mine && sub && ['active', 'past_due'].includes(sub.status) && monthly && (
          <YourPlan spaceId={space.id} mine={choices.mine} next={choices.next} plans={choices.plans} monthlyKobo={monthly.amount_kobo}
            from={sub.next_charge_at} onChanged={() => void queryClient.invalidateQueries({ queryKey: planChoicesKey(space.id, userId ?? 'none') })} />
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
                  renews ? (plansOn && choices?.mine && choices.mine.months > 1 ? `Your membership renews on it every ${choices.mine.months} months.`
                    : 'Your membership renews on it each month.') : "It won't be charged again."}`
              : m ? 'No card saved yet.' : '…'}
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
            <p className={s.help}>{m ? 'No payments yet.' : '…'}</p>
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
                    {quote.in_trial || longExit ? 'No early-exit charge' : `Early-exit charge: ${naira(quote.amount_kobo)}`}
                  </h3>
                  {quote.in_trial ? (
                    <p className={s.help}>{sub?.under_notice ? 'It’s still free for you' : 'You’re in your free trial'}, so there&apos;s nothing to pay. Your access ends on {longDate(quote.access_until)}.</p>
                  ) : longExit ? (
                    // PLANS-01 (Muheez, option B): no early-exit charge on a 3, 6 or 12-month plan, and no refund.
                    <p className={s.help}>
                      You&apos;re on a {quote.plan_months}-month plan, so there&apos;s no early-exit charge. Your access runs to{' '}
                      {longDate(quote.access_until)}, and nothing more is charged. What you&apos;ve already paid isn&apos;t refunded.
                    </p>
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
                        early-exit charge.{plansOn ? ' What you have already paid is not refunded.' : ''}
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
                <p className={s.help}>{underNotice ? 'Leaving is free, and you keep your access until the date above.' : 'Your early-exit charge is shown before you confirm. Nothing changes until you do.'}</p>
                {plansOn && <p className={s.help}>Leaving early isn&apos;t refunded: you keep access until the end of the period you&apos;ve paid for.</p>}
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

const NEXT_FAILURE: Record<NextPlanFailure, string> = {
  not_longer: 'You can only move to a longer plan.',
  no_next_payment: "There's no next payment to change: your membership isn't renewing.",
  payment_in_progress: 'A payment is being taken right now. Try again in a few minutes.',
  other: "We couldn't change your plan just now. Nothing has changed. Try again in a minute.",
};

/**
 * PLANS-01: her plan, and moving to a longer one. The move starts at her next payment: nothing is charged now and
 * nothing is split. Before it starts she can keep her plan after all.
 */
function YourPlan({ spaceId, mine, next, plans, monthlyKobo, from, onChanged }: {
  spaceId: string; mine: PlanOption; next: PlanOption | null; plans: PlanOption[]; monthlyKobo: number; from: string | null; onChanged: () => void;
}) {
  const longer = plans.filter((plan) => plan.months > mine.months);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const choice = longer.find((plan) => plan.id === picked) ?? null;

  async function move(planId: string | null) {
    setBusy(true);
    setFailure(null);
    setMessage(null);
    try {
      await chooseNextPlan(spaceId, planId);
      const to = longer.find((plan) => plan.id === planId);
      setMessage(to ? `Done. From ${from ? longDate(from) : 'your next payment'} you're on ${planName(to.months).toLowerCase()}, ${naira(to.amount_kobo)}.`
        : `Done. You stay on ${planName(mine.months).toLowerCase()}.`);
      setPicked(null);
      onChanged();
    } catch (e) {
      setFailure(NEXT_FAILURE[(e as { reason?: NextPlanFailure }).reason ?? 'other']);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${s.section} ${look.card}`} aria-labelledby="plan-h">
      <h2 id="plan-h">Your plan</h2>
      <p className={s.help}>{planName(mine.months)}, {naira(mine.amount_kobo)}{per(mine)}.</p>
      {next ? (
        <>
          <p className={s.help}>
            From {from ? longDate(from) : 'your next payment'}: {planName(next.months).toLowerCase()}, {naira(next.amount_kobo)}. Nothing is
            charged before then.
          </p>
          <Button variant="secondary" disabled={busy} onClick={() => void move(null)}>
            {busy ? 'Saving…' : `Keep ${planName(mine.months).toLowerCase()}`}
          </Button>
        </>
      ) : longer.length > 0 && (
        <>
          <PlanPicker legend="Move to a longer plan" plans={longer} monthlyKobo={monthlyKobo} value={picked} onChange={setPicked} disabled={busy} />
          <p className={s.help}>It starts at your next payment{from ? `, on ${longDate(from)}` : ''}. Nothing is charged now.</p>
          <Button variant="secondary" disabled={busy || !choice} onClick={() => choice && void move(choice.id)}>
            {busy ? 'Saving…' : choice ? `Move to ${planName(choice.months).toLowerCase()}` : 'Choose a plan above'}
          </Button>
        </>
      )}
      {message && <p className={s.notice} role="status">{message}</p>}
      {failure && <p className={s.error} role="alert">{failure}</p>}
    </section>
  );
}
