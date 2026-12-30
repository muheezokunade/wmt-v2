import { notLoaded } from '../../lib/loaded';
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, FieldHelp, ScreenSkeleton, SegmentedControl, SubHeader, TextButton } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useSpaceRules } from '../../lib/onboarding';
import { useAuth } from '../../lib/auth';
import {
  adminPaymentsCsv, adminPaymentsKey, amountLabel, filterPayments, memberStanding, oldExitCharges, paidTo, isOpenDispute, markedByHand, onItsWay, sameMoney, openDispute, openDuplicate, paymentLabel, toSortOut, type PaymentFilter, startRefund, useAdminPayments, writeAdminPayment,
  type AdminPayment, type AdminPayments, type MembershipExit, type Reconciliation, useLatestReconciliation,
  usesTestPayments,
} from '../../lib/adminPayments';
import { LongText } from '../../components/LongText';
import s from './Payments.module.css';
import a from './Admin.module.css';
import { formatDateTimeIn } from '../../lib/time';
import { usePlanChoices } from '../../lib/membership';
import { supabase } from '../../lib/supabase';
import { MemberPlans } from './MemberPlans';

type Due = { amount_kobo: number; currency: string; months: number };
type Actions = {
  mark: (member: string, reference: string, expectedKobo?: number) => Promise<void>;
  /** PLANS-01: what "Mark paid" would record for her (her plan, or the longer one she moves to). */
  due?: (member: string) => Promise<Due | null>;
  refund: (payment: string, reason: string) => Promise<string>;
  settle: (exit: string, settlement: 'collected' | 'waived', reference: string) => Promise<void>;
};

/** Paystack's dispute status, in words. */
const disputeLabel = (status: string) => isOpenDispute(status) ? 'Dispute to answer in Paystack'
  : status.startsWith('resolved') ? 'Dispute over' : 'Dispute, with the bank';
/** Someone whose membership still runs: a date from one that has ended says nothing true today. */
const paying = (m: AdminPayments['members'][number]) => m.membership === 'active' && m.subscription !== null && m.subscription !== 'ended';
const formatDate = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(iso));

function PaymentForm({ label, help, button, submit, min = 3, max = 300, words = false }: {
  label: string; help: string; button: string; submit: (value: string) => Promise<string>; min?: number; max?: number;
  /** A reason in the owner's own words, not a reference: it has no small limit. */
  words?: boolean;
}) {
  const input = useId();
  const [sent, setSent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean }>();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = String(new FormData(form).get('reference') ?? '').trim();
    if (value.length < min) return;
    setBusy(true);
    setResult(undefined);
    try {
      setResult({ text: await submit(value), error: false });
      form.reset();
      setSent((n) => n + 1);
    } catch (error) {
      const code = (error as { message?: string })?.message;
      const detail = code === 'payment_reference_in_use' ? 'That reference is already in WMT, so this didn’t mark anything paid. Look for it under Payments: if it says Pending, it changes to Paid by itself once Paystack has the money.'
        : code === 'provider_confirmation_unavailable' ? 'Paystack hasn’t confirmed the request. Retrying uses the same refund reference.'
          : code === 'membership_cancel_pending' ? 'This member is scheduled to leave.'
            : code === 'amount_changed' ? 'The plan has changed since this opened. Close it and open it again to see what it records.'
            : code === 'second_step_required' ? 'Refunds need your authenticator code. Sign out, sign back in with the code, then try again.'
              : 'Couldn’t save this change. Check the details and try again.';
      setResult({ text: detail, error: true });
    } finally { setBusy(false); }
  }
  return <form onSubmit={(event) => void save(event)} className={s.form}>
    <FieldHelp label={<label htmlFor={input}>{label}</label>} help={help} />
    {words ? <LongText key={sent} grow id={input} name="reference" required minLength={min} disabled={busy} />
      : <input id={input} name="reference" required minLength={min} maxLength={max} disabled={busy} />}
    <Button type="submit" variant="secondary" disabled={busy}>{busy ? 'Saving…' : button}</Button>
    {result && <p role={result.error ? 'alert' : 'status'}>{result.text}</p>}
  </form>;
}

/**
 * Mark membership paid. PLANS-01: when the Space can tell (admin_membership_due), it first says what it records
 * ("₦50,000 for 12 months"), whether or not longer plans are switched on now, and sends that amount, so a transfer for a
 * different plan is refused rather than recorded as the wrong length. Mark paid waits for that answer; if the question
 * fails it says so and doesn't record.
 */
function MarkPaid({ member, actions, coming }: { member: string; actions: Actions; coming?: AdminPayment }) {
  const [due, setDue] = useState<Due | null | 'failed' | 'asking'>(actions.due ? 'asking' : null);
  const [asked, setAsked] = useState(false);
  function opened(event: React.SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open || asked || !actions.due) return;
    setAsked(true);
    void actions.due(member).then((answer) => setDue(answer ?? null)).catch(() => setDue('failed'));
  }
  const known = due !== null && typeof due === 'object' ? due : null;
  return <details onToggle={opened}>
    <summary>Mark membership paid</summary>
    {coming && <p>They started paying {amountLabel(coming.amount, coming.currency)} with Paystack on {formatDateTimeIn(new Date(coming.recorded_at), 'Africa/Lagos')}, and it hasn’t arrived.
      If that’s the money you mean, wait: it changes to Paid by itself once Paystack has it. Marking it too would count it twice.</p>}
    {known && <p>This records {amountLabel(known.amount_kobo, known.currency)} for {known.months === 1 ? '1 month' : `${known.months} months`}. Check it
      matches the payment you received.</p>}
    {due === 'failed' && <p role="alert">Couldn’t check what this records. Close it and open it again.</p>}
    {due === 'asking' && asked && <p role="status">Checking what this records…</p>}
    {due === 'asking' || due === 'failed' ? null : <PaymentForm label="Payment reference" help="Enter the reference from the payment already received, with at least six characters."
      min={6} max={100} button="Mark paid" submit={async (reference) => {
        await (known ? actions.mark(member, reference, known.amount_kobo) : actions.mark(member, reference));
        return 'Membership payment recorded.';
      }} />}
  </details>;
}

/** REFUND-UI: live payments are refunded in Paystack, and it tells this app when the money has gone back. */
function PaystackRefundSteps({ payment, longPlans }: { payment: AdminPayment; longPlans: boolean }) {
  return <details>
    <summary>How to refund this in Paystack</summary>
    {longPlans && <NoEarlyRefunds />}
    <ol className={s.steps} aria-label="Refund steps">
      <li>Sign in to <a href={PAYSTACK} target="_blank" rel="noreferrer">Paystack</a> and open Transactions.</li>
      <li>Search for the reference <strong className={s.reference}>{payment.reference}</strong> and open the payment.</li>
      <li>Open the Refunds tab, choose New Refund, and refund the full amount, {amountLabel(payment.amount, payment.currency)}. A part refund isn&apos;t picked up here.</li>
      <li>If they paid by bank transfer, Paystack may ask for their account details. Look in Refunds for “Needs attention”, and enter them there.</li>
      <li>There&apos;s nothing to record here. When Paystack has sent the money back, this payment changes to Reversed and the saved card is no longer charged. If they cancelled first, they keep the rest of that month. If not, the time it paid for is taken off.</li>
    </ol>
    <p>Paystack says the money takes 3 to 10 working days, and it keeps its own fee.</p>
  </details>;
}

/** PLANS-01 (Muheez, 18 Dec): no refunds for leaving early, on any plan. */
function NoEarlyRefunds() {
  return <p>Leaving early isn&apos;t refunded, on any plan: a member who cancels keeps access to the end of the time already paid for.
    Refund only a mistake, such as a payment made twice.</p>;
}

function PaymentHistory({ payment, duplicate, byHand = null, actions, longPlans = false, testMode }: {
  byHand?: string | null; payment: AdminPayment; duplicate: boolean; actions: Actions; longPlans?: boolean; testMode: boolean;
}) {
  const canRefund = testMode && payment.refundable && (!payment.refund || ['reserved', 'failed'].includes(payment.refund));
  return <article className={s.record}>
    <h4>{amountLabel(payment.amount, payment.currency)} · {paymentLabel(payment.status)}</h4>
    <p>{formatDate(payment.recorded_at)} · {payment.manual ? 'Recorded by owner' : 'Paystack'}</p>
    <CopyReference reference={payment.reference} />
    {payment.duplicate && byHand && payment.status === 'success' ? <p>{sameMoney(byHand)}</p>
      : payment.duplicate ? payment.status === 'success' && <p>Paid twice: two checkouts were open. This one didn&apos;t add a month: refund it by hand.</p>
      : duplicate && <p>Possible duplicate payment.</p>}
    {payment.after_cancel && <p>Paid after the member cancelled. It didn&apos;t restart the membership: refund it by hand.</p>}
    {payment.dispute && <p>{disputeLabel(payment.dispute)}</p>}
    {payment.refund && <p>Refund · {paymentLabel(payment.refund)}</p>}
    {canRefund && <details>
      <summary>{payment.refund === 'reserved' ? 'Retry refund request' : 'Refund payment'}</summary>
      <p>Send a full refund to the original payment method.</p>
      {longPlans && <NoEarlyRefunds />}
      <PaymentForm words label="Refund reason" help="Write a short reason for the audit log." button="Request full refund"
        submit={async (value) => {
          const result = await actions.refund(payment.id, value);
          return result === 'processed' ? 'Payment refunded.' : result === 'failed' ? 'Paystack couldn’t process the refund.'
            : 'Refund requested. The status will update when Paystack responds.';
        }} />
    </details>}
    {!testMode && payment.refundable && <PaystackRefundSteps payment={payment} longPlans={longPlans} />}
  </article>;
}

function ExitFee({ exit, owner, actions }: { exit: MembershipExit; owner: boolean; actions: Actions }) {
  return <article className={s.record}>
    <h4>{exit.amount ? amountLabel(exit.amount) : 'No early-exit fee'}</h4>
    <p>{exit.days} days remaining · {exit.voice_notes} buddy voice notes owed</p>
    {exit.settled_at && <p>{exit.settlement === 'waived' ? 'Waived' : 'Collected'} · {formatDate(exit.settled_at)}</p>}
    {exit.amount > 0 && !exit.settled_at && <>
      <details>
        <summary>Record fee collected</summary>
        <PaymentForm label="Payment reference" help="Enter the reference for the fee already received."
          button="Record collected fee" submit={async (reference) => {
            await actions.settle(exit.id, 'collected', reference);
            return 'Fee recorded as collected.';
          }} />
      </details>
      {owner && <details>
        <summary>Waive fee</summary>
        <PaymentForm words label="Waiver reason" help="Write a short reason for waiving this fee."
          button="Confirm waiver" submit={async (reason) => {
            await actions.settle(exit.id, 'waived', reason);
            return 'Fee waived.';
          }} />
      </details>}
    </>}
  </article>;
}

const PAYSTACK = 'https://dashboard.paystack.com/#/transactions';

function CopyReference({ reference }: { reference: string }) {
  const [said, setSaid] = useState('Copy');
  return <button type="button" className={s.copy} aria-label={`Copy the reference ${reference}`} onClick={() => {
    void Promise.resolve(navigator.clipboard?.writeText(reference) ?? Promise.reject(new Error('no clipboard')))
      .then(() => setSaid('Copied'), () => setSaid('Couldn’t copy'));
  }}><span className={s.ref}>{reference}</span> <span aria-live="polite">{said}</span></button>;
}

/**
 * M-61: one card for everything waiting on somebody: last night's check with Paystack (PAY-05, F-09), disputes, and
 * payments to refund by hand (F18-11, F18-12). `report` is undefined while it loads, and null before the first check.
 */
export function SortOut({ report, payments = [], names = new Map(), onMember, failed, retrying, onRetry }: {
  report: Reconciliation | null | undefined; payments?: AdminPayment[]; names?: Map<string, string>;
  onMember?: (id: string) => void; failed?: boolean; retrying?: boolean; onRetry?: () => void;
}) {
  const items = toSortOut(payments, failed ? undefined : report);
  const checked = report && !failed ? formatDateTimeIn(new Date(report.run_at), 'Africa/Lagos', false) : null;
  const status = failed ? null
    : report === null ? 'No check with Paystack has run yet. It runs every night at 1:30am.'
      : checked && (items.length ? `Checked with Paystack ${checked}.` : report?.ok ? `Checked ${checked}. All payments match.` : `Checked ${checked}. Nothing left to sort out.`);
  if (!failed && !status && !items.length) return null;
  return <section className={`${s.sortOut} ${items.length || failed ? s.sortOpen : ''}`} aria-label="To sort out">
    {items.length > 0 && <h2>To sort out <span className={s.count}>{items.length}</span></h2>}
    {items.some((item) => item.action === 'paystack') && <p className={s.why}>To find a payment in Paystack, copy its reference and search for it there.</p>}
    {items.length > 0 && <ul className={s.sortList}>{items.map((item) => {
      const name = item.user ? names.get(item.user) ?? 'A former member' : 'We don’t know who paid';
      return <li key={item.reference} className={s.sortItem}>
        <div className={s.sortBody}>
          <p className={s.sortName}>{name}</p>
          <p className={item.urgent ? s.bad : s.warn}>{item.what}</p>
          <p>{[item.amount, item.at && formatDate(item.at)].filter(Boolean).join(' · ')}</p>
          <p className={s.why}>{item.why}</p>
          <CopyReference reference={item.reference} />
        </div>
        {item.action === 'member' && item.user && names.has(item.user) && onMember
          ? <Button variant="secondary" aria-label={`Open ${name}`} onClick={() => onMember(item.user!)}>Open member</Button>
          : <a className={s.open} href={PAYSTACK} target="_blank" rel="noreferrer">Open in Paystack</a>}
      </li>;
    })}</ul>}
    {failed ? <>
      <p role="alert">We couldn’t load last night’s check with Paystack. Check your connection and try again.</p>
      <Button type="button" variant="secondary" disabled={retrying} onClick={onRetry}>Try again</Button>
    </> : status && <p role="status" className={s.checked}>{status}</p>}
  </section>;
}

// A-03, N-130: the payments across every member, the ones that can't wait first.
const FILTERS: Array<[PaymentFilter, string]> = [
  ['disputes', 'Disputes'], ['duplicates', 'Possible duplicates'], ['all', 'All payments'], ['refunds', 'Refunds'], ['unpaid', 'Pending or failed'],
];
const PAGE = 20;
const TONE = { bad: s.bad, warn: s.warn, ok: s.ok, quiet: s.quiet };

export function PaymentsScreen({ data, owner, actions, onExport, longPlans = false, testMode = false, sortOut, plans, lock }: {
  data: AdminPayments; owner: boolean; actions: Actions; onExport: () => void; longPlans?: boolean;
  /** PAID-UP-TO: the group's lock, so "Paid up to" names the same day as the member's own page. */
  lock?: string;
  /** REFUND-UI: Paystack test keys, where the app can refund. Off (live) unless told otherwise. */
  testMode?: boolean;
  /** Last night's check with Paystack. */
  sortOut?: { report: Reconciliation | null | undefined; failed?: boolean; retrying?: boolean; onRetry?: () => void };
  plans?: ReactNode;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  // N-116: on a phone or tablet the member opens as a page of their own, so Back leads to the list and the same place
  // in it. Kept out of the address: that can be shared, and this says whose payments were being looked at.
  const selected = (location.state as { member?: string } | null)?.member;
  const [search, setSearch] = useState('');
  const [inactiveOpen, setInactiveOpen] = useState(false);
  const [view, setView] = useState<'members' | 'payments'>('members');
  const [filter, setFilter] = useState<PaymentFilter>('all');
  const [pages, setPages] = useState(1);
  const detail = useRef<HTMLElement>(null);
  const member = data.members.find((item) => item.id === selected);
  const place = useRef<number | null>(null);
  const open = (id: string) => {
    if (!member) place.current = window.scrollY;
    void navigate({ pathname: location.pathname, search: location.search }, { state: { member: id }, replace: Boolean(member), preventScrollReset: true });
  };
  const openId = member?.id;
  useLayoutEffect(() => {
    if (!openId && place.current !== null) {
      window.scrollTo(0, place.current);
      place.current = null;
    }
    // N-124: by the page's own column (the CSS splits at 900px of it), not the window.
    if (openId) detail.current?.scrollIntoView?.({ block: ((detail.current?.closest('[data-open]') as HTMLElement | null)?.clientWidth ?? window.innerWidth) < 900 ? 'start' : 'nearest' });
  }, [openId]);

  const names = new Map(data.members.map((item) => [item.id, item.name]));
  const nameOf = (payment: AdminPayment) => (payment.user && names.get(payment.user)) || 'A former member';
  const wanted = search.trim().toLowerCase();
  const lastPaid = new Map<string, string>();
  for (const payment of data.payments) if (payment.user && payment.status === 'success' && !lastPaid.has(payment.user)) lastPaid.set(payment.user, payment.recorded_at);
  const standings = data.members.map((item) => ({ item, at: memberStanding(item, formatDate, undefined, lock) }));
  const attention = standings.filter(({ at }) => at.tone === 'bad' || at.tone === 'warn').length;
  const members = standings.filter(({ item }) => item.name.toLowerCase().includes(wanted)
    || data.payments.some((payment) => payment.user === item.id && payment.reference.toLowerCase().includes(wanted)))
    .sort((one, two) => one.at.rank - two.at.rank);
  // PAYMENTS-ACTIVE: members whose membership is active, as on Admin › Members; the rest under "Inactive". Search finds both.
  const activeCount = data.members.filter((item) => item.membership === 'active').length;
  const inactiveCount = data.members.length - activeCount;
  const activeShown = members.filter(({ item }) => item.membership === 'active');
  const inactiveShown = members.filter(({ item }) => item.membership !== 'active');
  // A search that finds inactive members opens the list itself; then the row can't close it, so it shows no "Hide".
  const searchOpened = Boolean(wanted) && inactiveShown.length > 0;
  const showInactive = inactiveOpen || searchOpened;
  const memberRow = ({ item, at }: (typeof members)[number]) => {
    const last = lastPaid.get(item.id);
    const active = paying(item);
    return <button key={item.id} type="button" className={`${s.row} ${s.memberRow}`} aria-current={item.id === openId || undefined} onClick={() => open(item.id)}>
      <span className={s.rowBody}><span className={s.rowName}>{item.name}</span>
        {at.fact && <span className={`${s.rowFact} ${s.narrow}`}>{at.fact}</span>}</span>
      <span className={TONE[at.tone]}>{at.word}</span>
      <span className={s.wide}>{active && item.paid_until ? formatDate(paidTo(item.paid_until, undefined, lock)) : '–'}</span>
      <span className={s.wide}>{active && item.next_payment ? formatDate(item.next_payment) : '–'}</span>
      <span className={s.wide}>{last ? formatDate(last) : '–'}</span>
    </button>;
  };
  const listed = filterPayments(data.payments, filter).filter((payment) =>
    nameOf(payment).toLowerCase().includes(wanted) || payment.reference.toLowerCase().includes(wanted));
  const payments = data.payments.filter((payment) => payment.user === member?.id);
  const exits = oldExitCharges(data.exits).filter((exit) => exit.user === member?.id);

  return <div className={s.body} data-open={member ? true : undefined}>
    <div className={s.around}>
      <SortOut report={sortOut?.report} failed={sortOut?.failed} retrying={sortOut?.retrying} onRetry={sortOut?.onRetry}
        payments={data.payments} names={names} onMember={open} />
      {plans}
      <div className={s.toolbar}>
        <label htmlFor="payment-member-search">Find a member</label>
        <input type="search" id="payment-member-search" placeholder="Name or payment reference" value={search} onChange={(event) => setSearch(event.target.value)} />
        <div className={s.views}>
          <SegmentedControl label="Show" value={view} onChange={(next) => { setView(next); setPages(1); }}
            options={[{ id: 'members', name: 'Members' }, { id: 'payments', name: 'Payments' }]} />
          <TextButton onClick={onExport}>Download CSV</TextButton>
        </div>
        {view === 'payments' && <div className={s.chips} role="group" aria-label="Which payments">
          {FILTERS.map(([id, label]) => {
            const count = filterPayments(data.payments, id).length;
            const waiting = id === 'disputes' ? data.payments.some(openDispute) : id === 'duplicates' && count > 0;
            return <button key={id} type="button" aria-pressed={filter === id} data-waiting={waiting || undefined}
              className={`${a.filter} ${filter === id ? a.filterOn : ''}`} onClick={() => { setFilter(id); setPages(1); }}>
              {label} <span className={s.chipCount}>{count}</span>
            </button>;
          })}
        </div>}
      </div>
    </div>
    <div className={s.grid}>
      {view === 'payments' && <section className={`${s.lookPanel} ${s.list}`} aria-label="Payments">
        <h2>{FILTERS.find(([id]) => id === filter)?.[1]}</h2>
        {listed.slice(0, pages * PAGE).map((payment) => {
          const inner = <>
            <span className={s.rowBody}>
              <span className={s.rowName}>{nameOf(payment)}</span>
              <span className={s.rowFact}>{formatDate(payment.recorded_at)}
                {payment.refund ? ` · Refund: ${paymentLabel(payment.refund)}` : ''}
                {payment.dispute && <> · <span className={openDispute(payment) ? s.bad : undefined}>{disputeLabel(payment.dispute)}</span></>}
                {openDuplicate(payment, data.payments) && <> · <span className={s.warn}>{payment.duplicate && !markedByHand(payment, data.payments) ? 'Paid twice' : 'Possible duplicate'}</span></>}
              </span>
            </span>
            <span className={s.rowEnd}><span className={s.rowAmount}>{amountLabel(payment.amount, payment.currency)}</span>
              <span className={payment.status === 'success' ? s.ok : s.quiet}>{paymentLabel(payment.status)}</span></span>
          </>;
          return payment.user && names.has(payment.user)
            ? <button key={payment.id} type="button" className={s.row} aria-current={payment.user === openId || undefined} onClick={() => open(payment.user!)}>{inner}</button>
            : <div key={payment.id} className={s.row}>{inner}</div>;
        })}
        {listed.length === 0 && <p>{wanted ? 'No payments match this search.' : 'Nothing here.'}</p>}
        {listed.length > pages * PAGE && <Button variant="secondary" onClick={() => setPages((n) => n + 1)}>
          Show {Math.min(PAGE, listed.length - pages * PAGE)} more of {listed.length - pages * PAGE}
        </Button>}
      </section>}
      {view === 'members' && <section className={`${s.lookPanel} ${s.list}`} aria-label="Members">
        {/* PAYMENTS-ACTIVE (Reviewer, #830 06:40): the same number Admin › Members shows under Active; the rest folded below. */}
        <h2>Active members <span className={s.total}>{activeCount}</span></h2>
        {attention > 0 && <p className={s.attention}>{attention} need{attention === 1 ? 's' : ''} attention</p>}
        <div className={`${s.row} ${s.head}`} aria-hidden="true"><span>NAME</span><span>STATUS</span><span>PAID UP TO</span><span>NEXT PAYMENT</span><span>LAST PAYMENT</span></div>
        {activeShown.map(memberRow)}
        {members.length === 0 && <p>No members match this search.</p>}
        {inactiveCount > 0 && <>
          <button type="button" className={`${s.row} ${s.inactiveRow}`} aria-expanded={showInactive} aria-controls="payments-inactive"
            onClick={() => { if (!searchOpened) setInactiveOpen((v) => !v); }}>
            <span className={s.rowBody}><span className={s.rowName}>Inactive <span className={s.total}>{inactiveCount}</span></span>
              {wanted && <span className={s.rowFact}>{inactiveShown.length === 0 ? 'None match this search' : `${inactiveShown.length} match this search`}</span>}</span>
            {!searchOpened && <span className={s.quiet} aria-hidden="true">{showInactive ? 'Hide' : 'Show'}</span>}
          </button>
          {showInactive && <div id="payments-inactive">{inactiveShown.map(memberRow)}</div>}
        </>}
      </section>}
      {member && <section ref={detail} className={s.member} key={member.id} aria-label={member.name + ' payments'}>
        <div className={s.back}><TextButton onClick={() => navigate(-1)}>Back to the list</TextButton></div>
        <h2>{member.name}</h2>
        {(({ word, tone, fact }) => <><p className={TONE[tone]}>{word}</p>{fact && <p>{fact}</p>}</>)(memberStanding(member, formatDate, undefined, lock))}
        {member.membership === 'deactivated' && member.paid_until && Date.parse(member.paid_until) > Date.now() && <p>Nothing is charged while they’re inactive. The paid time they had left is kept for when they come back.</p>}
        {paying(member) && member.next_payment && <p>Next payment {formatDate(member.next_payment)}</p>}
        {owner && member.membership === 'active' && <MarkPaid member={member.id} actions={actions} coming={onItsWay(payments)} />}
        {!owner && member.membership === 'active' && <p>Only the owner can mark someone paid.</p>}
        <h3>Payments</h3>
        {payments.map((payment) => <PaymentHistory key={payment.id} payment={payment} actions={actions} longPlans={longPlans} testMode={testMode}
          duplicate={openDuplicate(payment, data.payments)} byHand={markedByHand(payment, data.payments)} />)}
        {payments.length === 0 && <p>No payments yet.</p>}
        {/* Leaving is free now: only for a charge from before. */}
        {exits.length > 0 && <h3>Early-exit charges</h3>}
        {exits.map((exit) => <ExitFee key={exit.id} exit={exit} owner={owner} actions={actions} />)}
      </section>}
    </div>
  </div>;
}

export function Component() {
  const space = useSpace();
  const user = useAuth().user?.id;
  const client = useQueryClient();
  // OWNER-ONLY (800000): payments are the owner's.
  const allowed = space.role === 'owner';
  const overview = useAdminPayments(space.id, user, allowed);
  const reconciliation = useLatestReconciliation(space.id, allowed);
  const lock = useSpaceRules(space.id).data?.lockTime;
  // PLANS-01: switched off, nothing below changes.
  const planChoices = usePlanChoices(space.id, allowed ? user ?? null : null);
  const longPlans = Boolean(planChoices.data?.on);
  // N-09: the report and the plans sit above the payments, so all three show together.
  const above = reconciliation.isLoading || planChoices.isLoading;
  const refresh = () => client.invalidateQueries({ queryKey: adminPaymentsKey(space.id, user) });
  const actions: Actions = {
    mark: async (member, reference, expectedKobo) => {
      await writeAdminPayment('admin_mark_membership_paid', { p_space: space.id, p_user: member, p_reference: reference,
        ...(expectedKobo !== undefined ? { p_expected_kobo: expectedKobo } : {}) });
      await refresh();
    },
    due: async (member) => {
      const { data, error } = await supabase().rpc('admin_membership_due', { p_space: space.id, p_user: member });
      if (error) throw error;
      return data as Due | null;
    },
    refund: async (payment, reason) => {
      try { return await startRefund(space.id, payment, reason); }
      finally { await refresh(); }
    },
    settle: async (exit, settlement, note) => {
      await writeAdminPayment('admin_settle_membership_exit', { p_space: space.id, p_exit: exit, p_settlement: settlement, p_note: note });
      await refresh();
    },
  };

  function download() {
    if (!overview.data) return;
    const blob = new Blob(['\uFEFF', adminPaymentsCsv(overview.data)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'wmt-payments-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }

  return <>
    <SubHeader title="Payments" subline="Membership fees and refunds" backTo="/you" />
    {!allowed ? <p className={s.body}>Only the group owner can see payments.</p>
      : notLoaded(overview) ? <div className={s.body}><LoadError what="the payments" reads={[overview]} /></div>
        : overview.data && !above ? <>
          <PaymentsScreen data={overview.data} owner={space.role === 'owner'} actions={actions} onExport={download} longPlans={longPlans}
            testMode={usesTestPayments(import.meta.env.VITE_PAYSTACK_PUBLIC_KEY)}
            sortOut={{ report: reconciliation.data, failed: reconciliation.isError, retrying: reconciliation.isFetching, onRetry: () => { void reconciliation.refetch(); } }}
            plans={longPlans && <MemberPlans spaceId={space.id} owner={space.role === 'owner'} />} lock={lock} />
        </>
          : <div className={s.body}><ScreenSkeleton label="Loading payments" hero={false} rows={6} /></div>}
  </>;
}
