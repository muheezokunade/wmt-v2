import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, Hero, HoldButton, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { groupWord, useSpace } from '../../app/space';
import { useSpaceRules } from '../../lib/onboarding';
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
import { SENT_ALREADY, accessTo, cardExpiry, cardName, dueOn, firstPaymentTerms, longDate, membershipStatus, paidFor, paidHow, paidUpTo, waitingLine } from '../../lib/membershipWords';
import { PlanPicker } from './PlanPicker';
import { AskForMoreTime } from '../../components/extensions/AskForMoreTime';
import { useProfile } from '../../lib/you';
import s from './You.module.css';
import look from './Account.module.css';
import own from './Membership.module.css';

/**
 * Membership (07 C19; PAY-02): what the member pays and until when, and Pay with Paystack Popup.
 * The membership starts only when Paystack's verified webhook reaches us (PAY-03): after Popup
 * says it's done we wait for the database, and closing Popup early changes nothing.
 * PAY-06: the next payment, and Cancel. Leaving is free (NO-EXIT-CHARGE, Muheez, 22 Dec): access runs to
 * the end of the period, and what's been paid isn't refunded. Change card is PAY-06 part 2.
 */

const MORE_TIME = 'Need a few more days? Ask, and the owner will decide.';

type Phase = 'idle' | 'starting' | 'paying' | 'confirming' | 'done' | 'closed' | 'slow';

const FAILURE: Record<string, string> = {
  unavailable: "Payments aren't switched on in this version of the app yet.",
  not_signed_in: 'Your sign-in has expired. Sign in again, then pay.',
  not_allowed: "You're not an active member of this group, so there's nothing to pay here.",
  already_paid: "You're already paid up for more than a week. Nothing to pay now.",
  exempt: "You don't pay a membership fee here, so there's nothing to pay.",
  paused: 'Payments are paused for a little while. Nothing was charged. Please try again later.',
  checkout_open: 'Your payment is already opening. Finish it in the Paystack window, or try again in two minutes. Nothing extra was charged.',
  renewal_pending: "Your card renewal is being charged right now, so there's nothing to pay here. Check back in a few minutes.",
  leaving: "You've cancelled, so there's nothing to pay while you still have days left. Nothing was charged.",
  network: "We couldn't reach the payment service. Check your connection and try again.",
  server: "Paystack couldn't start the payment just now. Nothing was charged. Try again in a minute.",
  popup: "Paystack's payment window couldn't open. Check your connection and try again.",
  plan: "That plan can't be chosen right now. Nothing was charged. Reload the page and choose again.",
};

/** PLANS-01: "a month", or "for 12 months". */
/** Nothing paid yet. FREE-DAYS: active in the free days means the month after them is already paid. */
const onTrial = (quote: ExitQuote) => quote.in_trial && quote.status !== 'active';
const per = (plan: { months: number }) => (plan.months === 1 ? ' a month' : ` for ${plan.months} months`);

export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const queryClient = useQueryClient();
  const membership = useMembership(space.id, userId);
  // PAID-UP-TO: the last paid day goes by the group's own lock (11pm until it's read).
  const lock = useSpaceRules(space.id).data?.lockTime;
  const timeZone = useProfile(userId).data?.time_zone ?? 'Africa/Lagos';
  const [phase, setPhase] = useState<Phase>('idle');
  // PAY-08 (audit, 6 Dec): after "Paystack says it's paid", keep checking (verify again and reload)
  // for up to 10 minutes instead of stopping after one try.
  const pending = useRef<{ reference: string; before: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const m = membership.data;
  const group = groupWord(space);
  const refetch = membership.refetch;
  // Dec-46: owners and admins never get a trial or a membership fee. NO-FEE: nor does a member the owner has made free.
  const staff = space.role === 'owner' || space.role === 'admin';
  const exempt = staff || Boolean(m?.noFee);
  // A group that charges nothing has no plan: say so, instead of a price that never comes.
  const free = !exempt && Boolean(m) && !m!.plan && !m!.subscription;
  // PLANS-01: switched off (long_plans), this page is exactly as it was.
  const choices = usePlanChoices(space.id, userId).data;
  const plansOn = !exempt && Boolean(choices?.on) && (choices?.plans.length ?? 0) > 1;
  const monthly = choices?.plans.find((plan) => plan.months === 1) ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const canPay = !exempt && Boolean(m?.plan) && !paidUp(m?.subscription ?? null) && m?.subscription?.status !== 'cancelled';
  // Her first payment (after the trial, or on joining) is where she chooses; after that it's her plan, or the longer
  // one she moves to from her next payment.
  const choosing = plansOn && canPay && Boolean(choices?.first_payment);
  const chosen: PlanOption | null = choosing ? choices!.plans.find((plan) => plan.id === (picked ?? choices!.mine?.id ?? monthly?.id)) ?? null : null;
  const owed: { months: number; amount_kobo: number } | null =
    chosen ?? (plansOn ? choices?.next ?? choices?.mine ?? null : null) ?? (m?.plan ? { months: 1, amount_kobo: m.plan.amount_kobo } : null);
  // What the words name is what's paid next: the plan being chosen, else theirs.
  const { word, line, big } = exempt ? { word: '', line: '' } : membershipStatus(m, owed, Date.now(), timeZone, lock);
  const busy = phase === 'starting' || phase === 'paying' || phase === 'confirming';

  // PAY-06: cancel, saying first when access ends.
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
      setCancelError("We couldn't check when your access would end. Check your connection and try again.");
      setCancelPhase('idle');
    }
  }

  async function confirmCancel() {
    if (!quote || !userId) return;
    setCancelError(null);
    setCancelPhase('cancelling');
    try {
      // Always nothing: a database that would still charge refuses this, so nobody owes what they weren't shown.
      const done = await cancelMembership(space.id, 0);
      setQuote(done);
      setCancelPhase('done');
      // Show it at once (no more payments), then read the database's copy.
      queryClient.setQueryData<Membership>(membershipKey(space.id, userId), (old) =>
        old?.subscription ? { ...old, subscription: { ...old.subscription, status: 'cancelled', next_charge_at: null } } : old,
      );
      void queryClient.invalidateQueries({ queryKey: membershipKey(space.id, userId) });
    } catch (e) {
      const reason = (e as { reason?: CancelFailure }).reason ?? 'other';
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
      // Paid in another tab, perhaps: show the page as it now is.
      void membership.refetch();
      return;
    }
    setPhase('paying');
    let outcome: 'paid' | 'closed';
    try {
      outcome = await openPopup(access);
    } catch {
      // Paystack's window also fails when this payment is already paid (another tab, or a transfer that has just landed).
      if (!['applied', 'already'].includes(await verifyPayment(reference))) {
        setError(FAILURE.popup!);
        setPhase('idle');
        return;
      }
      outcome = 'paid';
    }
    if (outcome === 'closed') {
      setPhase('closed');
      void membership.refetch();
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
    // Every 30 seconds, since a member can ask 20 times an hour.
    const timer = window.setInterval(() => {
      if (Date.now() - started > 10 * 60_000) { window.clearInterval(timer); return; }
      void verifyPayment(reference).then(() => refetch());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [phase, refetch]);
  // PAY-WRONG: a payment from before that hasn't arrived. Ask Paystack as the page opens, then look again every minute
  // (and ask again every five), so a transfer shows here when it lands.
  const waiting = canPay && (phase === 'idle' || phase === 'closed') ? m?.waiting ?? null : null;
  const awaited = waiting?.reference;
  useEffect(() => {
    if (!awaited) return;
    let looks = 0;
    const look = async () => {
      if (looks % 5 === 0) await verifyPayment(awaited);
      looks += 1;
      void refetch();
    };
    void look();
    const timer = window.setInterval(() => void (looks < 60 ? look() : window.clearInterval(timer)), 60_000);
    return () => window.clearInterval(timer);
  }, [awaited, refetch]);
  useEffect(() => {
    const now = membership.data?.subscription;
    if (phase === 'slow' && now?.status === 'active' && now.current_period_end !== (pending.current?.before ?? null)) setPhase('done');
  }, [phase, membership.data]);

  const sub = m?.subscription;
  const underNotice = sub?.status === 'trialing' && Boolean(sub.under_notice);
  const renews = !exempt && !underNotice && Boolean(sub && ['trialing', 'active', 'past_due', 'blocked'].includes(sub.status));
  // PAY-WRONG: a card that has expired, or will have by the next payment, is said before it's refused.
  const expires = m?.card ? cardExpiry(m.card, Math.max(Date.now(), Date.parse(sub?.next_charge_at ?? '') || 0)) : null;
  const expiry = expires && { month: expires, gone: Boolean(cardExpiry(m!.card!, Date.now())) };
  const notice =
    phase === 'starting'
      ? 'Opening Paystack…'
      : phase === 'paying'
        ? 'Finish paying in the Paystack window.'
        : phase === 'confirming'
          ? 'Confirming your payment with Paystack…'
          : phase === 'done'
            ? `Payment received. ${sub?.current_period_end ? `You're paid up to ${paidUpTo(sub.current_period_end, lock)}.` : ''}`
            : phase === 'closed'
              // Not once it has landed: the page then says what they're paid up to.
              ? canPay ? `Payment not finished. Pay whenever you’re ready. ${SENT_ALREADY}` : null
              : phase === 'slow'
                ? "Paystack says it's paid. We're still waiting for its confirmation; this page shows it as soon as it arrives."
                : waiting ? waitingLine(waiting.created_at, timeZone) : null;

  // While a payment may be on its way, that is read before Pay, and Pay is the lighter button (Reviewer, 23 Dec).
  const unsure = Boolean(notice) && canPay && Boolean(m?.plan && owed) && ['idle', 'closed', 'slow'].includes(phase);

  // Never "Not paid yet", "No card" or "No payments" when we couldn't read them.
  if (!staff && notLoaded(membership)) {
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
      <div className={`${s.body} ${own.page}`}>
        <div className={`${s.heroBleed} ${exempt || free ? '' : own.price}`}>
          {/* UI audit finding 31: plain words for owners and admins, and no price for someone who doesn't pay. */}
          <Hero
            label={exempt ? 'NO FEE FOR YOU' : free ? 'NO FEE' : `MEMBERSHIP · ${membership.isLoading ? '…' : word}`}
            value={exempt ? <span className={s.heroWords}>You don’t pay for {group}.</span>
              : free ? <span className={s.heroWords}>{group} is free.</span>
              // FEE-WORDS: the days, not the money, before and during the 10 days; the fee is in the line, once.
              : big ? big.value
              : plansOn && (chosen ?? choices?.mine) ? naira((chosen ?? choices!.mine)!.amount_kobo) : m?.plan ? naira(m.plan.amount_kobo) : '…'}
            unit={exempt ? undefined : big ? big.unit || undefined : plansOn && (chosen ?? choices?.mine) ? ((chosen ?? choices!.mine)!.months === 1 ? ' a month' : undefined)
              : m?.plan ? ' a month' : undefined}
            line={exempt ? (staff ? 'Owners and admins of a group have no membership fee.' : 'The owner has made your membership free. You do everything every member does.')
              : free ? 'There’s nothing to pay in this group.'
              : !big && plansOn && (chosen ?? choices?.mine) && (chosen ?? choices!.mine)!.months > 1 ? `For ${(chosen ?? choices!.mine)!.months} months. ${line}` : line}
            tint="neutral"
            sky
          >
            {!choosing && canPay && m?.plan && owed && <>
              {unsure && <p className={own.unsure} role="status">{notice}</p>}
              <Button block variant={unsure ? 'secondary' : 'primary'} disabled={busy || !isPaymentsConfigured} onClick={() => void pay()}>
                {busy ? 'Paying…' : `Pay ${naira(owed.amount_kobo)}`}
              </Button>
            </>}
          </Hero>
        </div>

        {/* PLANS-01: the choice sits below the hero, off the sky, with its Pay button under it. */}
        {choosing && monthly && owed && (
          <section className={`${s.section} ${look.card}`} aria-labelledby="choose-h">
            <h2 id="choose-h">Choose your plan</h2>
            <PlanPicker legend="Choose your plan" plans={choices!.plans} monthlyKobo={monthly.amount_kobo}
              value={chosen?.id ?? null} onChange={setPicked} disabled={busy} quietLegend />
            {/* M-52: what they pay, what it covers and that it isn't refunded, at reading size above the button. */}
            <div className={own.terms} aria-live="polite">
              {firstPaymentTerms(owed, sub ?? null, undefined, m?.freeUntil, m?.plan?.trial_days, lock).map((words) => <p key={words}>{words}</p>)}
            </div>
            <div className={`${s.actions} ${s.payChoice}`}>
              {unsure && <p className={own.unsure} role="status">{notice}</p>}
              <Button block variant={unsure ? 'secondary' : 'primary'} disabled={busy || !isPaymentsConfigured} onClick={() => void pay()}>
                {busy ? 'Paying…' : `Pay ${naira(owed.amount_kobo)}`}
              </Button>
              {!isPaymentsConfigured && <p className={s.payOff}>{FAILURE.unavailable}</p>}
            </div>
          </section>
        )}
        {!choosing && canPay && (sub?.status === 'trialing' || m?.freeUntil) && owed && (
          <div className={own.terms}>{firstPaymentTerms(owed, sub ?? null, undefined, m?.freeUntil, m?.plan?.trial_days, lock).map((words) => <p key={words}>{words}</p>)}</div>
        )}
        {!isPaymentsConfigured && canPay && !choosing && <p className={s.help}>{FAILURE.unavailable}</p>}
        {notice && !unsure && (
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
              {naira(owed.amount_kobo)}{plansOn && choices?.next ? ` for ${planName(choices.next.months).toLowerCase()}` : ''} {dueOn(sub.next_charge_at, lock)}
              {m.card?.last4 ? `, from your ${cardName(m.card)}.` : ". You'll get a link to pay the day before."}
            </p>
            {/* D-20: a renewal due within a week can be given more time by the owner. */}
            {Date.parse(sub.next_charge_at) - Date.now() <= 7 * 86_400_000 && (
              <AskForMoreTime kind="renewal" target={sub.id} deadline={sub.next_charge_at} timeZone={timeZone} intro={MORE_TIME}
                onDecided={() => void membership.refetch()} />
            )}
          </section>
        )}
        {plansOn && !choices?.first_payment && choices?.mine && sub && ['active', 'past_due'].includes(sub.status) && monthly && (
          <YourPlan spaceId={space.id} mine={choices.mine} next={choices.next} plans={choices.plans} monthlyKobo={monthly.amount_kobo}
            from={sub.next_charge_at} onChanged={() => void queryClient.invalidateQueries({ queryKey: planChoicesKey(space.id, userId ?? 'none') })} />
        )}
        {!exempt && sub?.status === 'past_due' && sub.grace_ends_at && (
          <AskForMoreTime kind="renewal" target={sub.id} deadline={sub.grace_ends_at} timeZone={timeZone} intro={MORE_TIME} className={look.card}
            onDecided={() => void membership.refetch()} />
        )}

        {/* NO-FEE: nothing to pay, so no card to add (a saved one is never charged again). */}
        {!(free && !m?.card) && !m?.noFee && <section className={`${s.section} ${look.card}`} aria-labelledby="card-h">
          <h2 id="card-h">Card</h2>
          {/* Only a membership that still renews says so; cancelled or ended says the card won't be charged
              again (Muheez's live test, 12 Dec), and Change card is hidden. */}
          <p className={s.help}>
            {m?.card?.last4
              ? `${cardName(m.card)}. ${
                  renews && expiry ? `It ${expiry.gone ? 'expired' : 'expires'} in ${expiry.month}${expiry.gone ? '' : ', before your next payment'}, so a payment on it may not go through. Change it below.`
                  : renews ? sub?.status === 'trialing' ? 'Your membership renews on it after your first payment.' : (plansOn && choices?.mine && choices.mine.months > 1 ? `Your membership renews on it every ${choices.mine.months} months.`
                    : 'Your membership renews on it each month.') : "It won't be charged again."}`
              : m ? 'No card saved yet.' : '…'}
          </p>
          {/* PAY-06 part 2 (Dec-54): Change card with a ₦50 card payment, which saves the new card for renewals. */}
          {renews && <>
            <p className={s.help}>
              {m?.card?.last4 ? 'To save a new card we charge ₦50 once to check it.' : 'Add a card: we charge ₦50 once to check it.'} It isn&apos;t
              refunded or taken off your next payment.
            </p>
            <Button variant="secondary" disabled={cardBusy || !isPaymentsConfigured} onClick={() => void changeCard()}>
              {cardBusy ? 'Opening Paystack…' : m?.card?.last4 ? 'Change card' : 'Add a card'}
            </Button>
            {cardNotice && <p className={s.notice} role="status">{cardNotice}</p>}
          </>}
        </section>}

        {/* NO-FEE: someone made free with no receipts has nothing to list; with receipts, they stay. */}
        {!((free || m?.noFee) && !m?.payments.length) && <section className={`${s.section} ${look.card}`} aria-labelledby="history-h">
          <h2 id="history-h">Payments</h2>
          {m?.payments.length ? (
            <ul className={s.payments}>
              {m.payments.map((p) => (
                <li key={p.id}>
                  <details className={own.receipt}>
                    <summary>
                      <span>{p.paid_at ? longDate(p.paid_at) : '—'}</span>
                      <span className={own.amount}>{naira(p.amount_kobo)}</span>
                      <span className={own.open}>Receipt</span>
                      {p.status === 'reversed' && <span className={own.twice}>Refunded</span>}
                      {m.twice?.includes(p.id) && <span className={own.twice}>Paid twice. An admin will refund this one.</span>}
                    </summary>
                    <dl>
                      {([['Paid for', paidFor(p)], ['Paid with', paidHow(p)], ['Reference', p.reference]] as const).map(([name, value]) =>
                        value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
                    </dl>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.help}>{m ? 'No payments yet. Each one you make shows here, with what it paid for.' : '…'}</p>
          )}
        </section>}

        {(cancellable || cancelPhase === 'done') && (
          <section className={`${s.section} ${look.card}`} aria-labelledby="cancel-h">
            <h2 id="cancel-h">{cancelPhase === 'asking' || cancelPhase === 'cancelling' ? 'Cancel your membership?' : 'Cancel membership'}</h2>
            {cancelPhase === 'done' && quote ? (
              <p className={s.notice} role="status">
                Cancelled. Your access runs to {accessTo(quote.access_until, !onTrial(quote), undefined, lock)}, and nothing more will be charged.
              </p>
            ) : cancelPhase === 'asking' || cancelPhase === 'cancelling' ? (
              quote && (
                <div className={own.leave} role="group" aria-labelledby="cancel-h">
                  {/* M-51, the board Muheez approved, without the charge he took away (22 Dec): what happens, a row each
                      (private.exit_quote and cancel_membership), and two things to try first. */}
                  <h3 id="exit-if" className={own.leaveTitle}>If you cancel</h3>
                  <ul className={own.leaveRows} aria-labelledby="exit-if">
                    <li><span><b>You keep your access</b><span>Until {accessTo(quote.access_until, !onTrial(quote), undefined, lock)}</span></span></li>
                    <li><span><b>No more payments</b><span>{m?.card ? "Your card isn't charged again" : 'Nothing more will be charged'}</span></span></li>
                    {onTrial(quote)
                      ? <li><span><b>Nothing to pay</b><span>{sub?.under_notice ? "It's still free for you" : `You're in your ${m?.plan?.trial_days ? `${m.plan.trial_days} days` : 'free days'}`}</span></span></li>
                      : <li><span><b>No refund</b><span>What you&apos;ve already paid isn&apos;t refunded</span></span></li>}
                  </ul>
                  <h3 id="exit-before" className={own.leaveTitle}>Before you go</h3>
                  <ul className={own.leaveRows} aria-labelledby="exit-before">
                    <li><Link to="/you/grace/pause"><span><b>Request a pause</b><span>1 to 30 days off, once an admin approves it</span></span><Next /></Link></li>
                    <li><Link to="/you/grace/comeback"><span><b>Comeback mode</b><span>Up to three actions, for three days</span></span><Next /></Link></li>
                  </ul>
                  <div className={own.leaveActions}>
                    <Button block disabled={cancelPhase === 'cancelling'} onClick={() => { setCancelPhase('idle'); setQuote(null); setCancelError(null); }}>
                      Keep my membership
                    </Button>
                    <div>
                      <HoldButton block variant="secondary" className={own.leaveNow} disabled={cancelPhase === 'cancelling'} onConfirm={() => void confirmCancel()}>
                        {cancelPhase === 'cancelling' ? 'Cancelling…' : 'Cancel membership'}
                      </HoldButton>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <>
                <p className={s.help}>{underNotice ? 'Leaving is free, and you keep your access until the date above.' : 'There’s no charge for leaving. Nothing changes until you confirm.'}</p>
                {plansOn && <p className={s.help}>Leaving early isn&apos;t refunded: you keep access until the end of the period you&apos;ve paid for.</p>}
                <Button variant="secondary" disabled={cancelPhase === 'loading'} onClick={() => void askToCancel()}>
                  {cancelPhase === 'loading' ? 'Checking…' : 'Cancel membership'}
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

function Next() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 5 7 7-7 7" />
    </svg>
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
