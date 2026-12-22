import { notLoaded } from '../../lib/loaded';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, FieldHelp, Row, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  adminPaymentsCsv, adminPaymentsKey, amountLabel, filterPayments, openDuplicate, paymentLabel, type PaymentFilter, startRefund, useAdminPayments, writeAdminPayment,
  type AdminPayment, type AdminPayments, type MembershipExit, type Reconciliation, useLatestReconciliation,
  usesTestPayments,
} from '../../lib/adminPayments';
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

const formatDate = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(iso));

function PaymentForm({ label, help, button, submit, min = 3, max = 300 }: {
  label: string; help: string; button: string; submit: (value: string) => Promise<string>; min?: number; max?: number;
}) {
  const input = useId();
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
    } catch (error) {
      const code = (error as { message?: string })?.message;
      const detail = code === 'payment_reference_in_use' ? 'That reference has already been recorded.'
        : code === 'provider_confirmation_unavailable' ? 'Paystack hasn’t confirmed the request. Retrying uses the same refund reference.'
          : code === 'membership_cancel_pending' ? 'This member is scheduled to leave.'
            : code === 'amount_changed' ? 'Her plan has changed since this opened. Close it and open it again to see what it records.'
            : code === 'second_step_required' ? 'Refunds need your authenticator code. Sign out, sign back in with the code, then try again.'
              : 'Couldn’t save this change. Check the details and try again.';
      setResult({ text: detail, error: true });
    } finally { setBusy(false); }
  }
  return <form onSubmit={(event) => void save(event)} className={s.form}>
    <FieldHelp label={<label htmlFor={input}>{label}</label>} help={help} />
    <input id={input} name="reference" required minLength={min} maxLength={max} disabled={busy} />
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
function MarkPaid({ member, actions }: { member: string; actions: Actions }) {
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
      <li>Sign in to <a href="https://dashboard.paystack.com/#/transactions" target="_blank" rel="noreferrer">Paystack</a> and open Transactions.</li>
      <li>Search for the reference <strong className={s.reference}>{payment.reference}</strong> and open the payment.</li>
      <li>Open the Refunds tab, choose New Refund, and refund the full amount, {amountLabel(payment.amount, payment.currency)}. A part refund isn&apos;t picked up here.</li>
      <li>There&apos;s nothing to record here. When Paystack has sent the money back, this payment changes to Reversed, any time it paid for is taken off, and the saved card is no longer charged.</li>
    </ol>
    <p>Paystack says the money takes 3 to 10 working days, and it keeps its own fee.</p>
  </details>;
}

/** PLANS-01 (Muheez, 18 Dec): no refunds for leaving early, on any plan. */
function NoEarlyRefunds() {
  return <p>Leaving early isn&apos;t refunded, on any plan: a member who cancels keeps access to the end of the time already paid for.
    Refund only a mistake, such as a payment made twice.</p>;
}

function PaymentHistory({ payment, duplicate, actions, longPlans = false, testMode }: {
  payment: AdminPayment; duplicate: boolean; actions: Actions; longPlans?: boolean; testMode: boolean;
}) {
  const canRefund = testMode && payment.refundable && (!payment.refund || ['reserved', 'failed'].includes(payment.refund));
  return <article className={s.record}>
    <h4>{amountLabel(payment.amount, payment.currency)} · {paymentLabel(payment.status)}</h4>
    <p>{formatDate(payment.recorded_at)} · {payment.manual ? 'Recorded by owner' : 'Paystack'} · {payment.reference}</p>
    {payment.duplicate ? payment.status === 'success' && <p>Paid twice: two checkouts were open. This one didn&apos;t add a month: refund it by hand.</p>
      : duplicate && <p>Possible duplicate payment.</p>}
    {payment.after_cancel && <p>Paid after the member cancelled. It didn't restart her membership: refund it by hand.</p>}
    {payment.dispute && <p>Paystack dispute · {payment.dispute}</p>}
    {payment.refund && <p>Refund · {paymentLabel(payment.refund)}</p>}
    {canRefund && <details>
      <summary>{payment.refund === 'reserved' ? 'Retry refund request' : 'Refund payment'}</summary>
      <p>Send a full refund to the original payment method.</p>
      {longPlans && <NoEarlyRefunds />}
      <PaymentForm label="Refund reason" help="Write a short reason for the audit log." button="Request full refund"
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
        <PaymentForm label="Waiver reason" help="Write a short reason for waiving this fee."
          button="Confirm waiver" submit={async (reason) => {
            await actions.settle(exit.id, 'waived', reason);
            return 'Fee waived.';
          }} />
      </details>}
    </>}
  </article>;
}

/** PAY-05: the latest nightly check with Paystack: everything matches, or what's missing on either side. */
export function ReconciliationReport({ report }: { report: Reconciliation | null | undefined }) {
  if (report === undefined) return null;
  const when = (iso: string) => formatDateTimeIn(new Date(iso), 'Africa/Lagos', false);
  const statuses = report?.status_mismatch ?? [];
  const duplicates = report?.possible_duplicate ?? [];
  const word = (status: string | null | undefined) => status === 'success' ? 'paid' : status ?? 'no record';
  const list = (title: string, line: string, items: Reconciliation['missing_in_wmt'], amount: (item: Reconciliation['missing_in_wmt'][number]) => string) =>
    items.length > 0 && <>
      <h3>{title} ({items.length})</h3>
      <p>{line}</p>
      <ul>{items.map((item) => <li key={item.reference}><code>{item.reference}</code> · {amount(item)}{item.paid_at ? ' · ' + when(item.paid_at) : ''}</li>)}</ul>
    </>;
  return <section className={s.body} aria-label="Nightly check with Paystack">
    <h2>Nightly check with Paystack</h2>
    {report === null ? <p>No check has run yet. It runs every night at 1:30am.</p> : <>
      <p role="status">{when(report.run_at)} · {report.ok
        ? `Everything matches: ${report.paystack_count} on Paystack, ${report.wmt_count} in WMT.`
        : `${report.missing_in_wmt.length + report.missing_in_paystack.length + report.amount_mismatch.length + statuses.length + duplicates.length} to look at.`}</p>
      {list('Paid on Paystack, missing in WMT', 'The member may be without access. Check the reference in Paystack, then record it with Mark paid.',
        report.missing_in_wmt, (item) => amountLabel(item.amount_kobo ?? 0))}
      {list('Paid in WMT, missing on Paystack', 'Check the reference in Paystack before doing anything.',
        report.missing_in_paystack, (item) => amountLabel(item.amount_kobo ?? 0))}
      {list('Different amounts', 'Paystack and WMT disagree on the amount.',
        report.amount_mismatch, (item) => `Paystack ${amountLabel(item.paystack_kobo ?? 0)}, WMT ${amountLabel(item.wmt_kobo ?? 0)}`)}
      {list('Different status', 'Paystack and WMT disagree on whether it was paid, or WMT has it paid but its invoice isn\'t. Check the reference in Paystack before doing anything.',
        statuses, (item) => `Paystack ${word(item.paystack_status)}, WMT ${word(item.wmt_status)}`
          + (item.invoice_status && item.invoice_status !== 'paid' ? `, invoice ${item.invoice_status}` : ''))}
      {list('Possible duplicates', 'The member may have paid twice. If so, refund one of the two from the member\'s payments.',
        duplicates, (item) => `${amountLabel(item.amount_kobo ?? 0)}, after ${item.other_reference ?? 'another payment'}`)}
    </>}
  </section>;
}

// A-03: what the list on the left shows: the members, or the payments across all of them.
const LISTS: Array<['members' | PaymentFilter, string]> = [
  ['members', 'Members'], ['all', 'All payments'], ['duplicates', 'Possible duplicates'], ['refunds', 'Refunds'],
  ['disputes', 'Disputes'], ['unpaid', 'Pending or failed'],
];
const PAGE = 20;

export function PaymentsScreen({ data, owner, actions, onExport, longPlans = false, testMode = false }: {
  data: AdminPayments; owner: boolean; actions: Actions; onExport: () => void; longPlans?: boolean;
  /** REFUND-UI: Paystack test keys, where the app can refund. Off (live) unless told otherwise. */
  testMode?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string>();
  const [list, setList] = useState<'members' | PaymentFilter>('members');
  const [pages, setPages] = useState(1);
  const detail = useRef<HTMLElement>(null);
  // On a phone the member's payments open below the list, out of sight.
  useEffect(() => { if (selected) detail.current?.scrollIntoView?.({ block: 'nearest' }); }, [selected]);
  const member = data.members.find((item) => item.id === selected);
  const members = data.members.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const payments = data.payments.filter((payment) => payment.user === member?.id);
  const names = new Map(data.members.map((item) => [item.id, item.name]));
  const nameOf = (payment: AdminPayment) => (payment.user && names.get(payment.user)) || 'A former member';
  const wanted = search.trim().toLowerCase();
  const listed = list === 'members' ? [] : filterPayments(data.payments, list).filter((payment) =>
    nameOf(payment).toLowerCase().includes(wanted) || payment.reference.toLowerCase().includes(wanted));
  const exits = data.exits.filter((exit) => exit.user === member?.id);
  // F18-11: payments that arrived after the member cancelled, waiting for a refund by hand.
  const afterCancel = data.payments.filter((payment) => payment.after_cancel && payment.refundable && !payment.refund);
  // F18-12: the second of two checkouts open at once, the same.
  const paidTwice = data.payments.filter((payment) => payment.duplicate && payment.refundable && !payment.refund);

  return <div className={s.body}>
    <div className={s.toolbar}>
      <div>
        <FieldHelp label={<label htmlFor="payment-member-search">Find a member</label>} help="Search by first name to see membership fees, refunds and early-exit charges. In the payment lists you can also search by reference." />
        <input type="search" id="payment-member-search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <Button variant="secondary" onClick={onExport}>Download CSV</Button>
    </div>
    {afterCancel.length > 0 && <p role="status">
      {afterCancel.length === 1 ? '1 payment' : `${afterCancel.length} payments`} arrived after the member cancelled. Refund {afterCancel.length === 1 ? 'it' : 'them'} by hand from the member's payments.
    </p>}
    {paidTwice.length > 0 && <p role="status">
      {paidTwice.length === 1 ? '1 payment was' : `${paidTwice.length} payments were`} made twice for the same month. Refund the second by hand from the member&apos;s payments.
    </p>}
    <div className={a.filters} role="group" aria-label="Show" style={{ margin: '0 0 1rem' }}>
      {LISTS.map(([id, label]) => <button key={id} type="button" aria-pressed={list === id}
        className={`${a.filter} ${list === id ? a.filterOn : ''}`} onClick={() => { setList(id); setPages(1); }}>
        {label} {id === 'members' ? data.members.length : filterPayments(data.payments, id).length}
      </button>)}
    </div>
    <div className={s.grid}>
      {list !== 'members' && <section className={s.lookPanel} aria-label="Payments">
        <h2>{LISTS.find(([id]) => id === list)?.[1]}</h2>
        {listed.slice(0, pages * PAGE).map((payment) => <Row key={payment.id}
          title={`${nameOf(payment)} · ${amountLabel(payment.amount, payment.currency)}`}
          subline={`${formatDate(payment.recorded_at)} · ${paymentLabel(payment.status)}`
            + (payment.refund ? ` · Refund: ${paymentLabel(payment.refund)}` : '') + (payment.dispute ? ` · Dispute: ${payment.dispute}` : '')
            + (openDuplicate(payment, data.payments) ? payment.duplicate ? ' · Paid twice' : ' · Possible duplicate' : '')}
          onClick={payment.user && names.has(payment.user) ? () => setSelected(payment.user ?? undefined) : undefined} />)}
        {listed.length === 0 && <p>{wanted ? 'No payments match this search.' : 'Nothing here.'}</p>}
        {listed.length > pages * PAGE && <Button variant="secondary" onClick={() => setPages((n) => n + 1)}>
          Show {Math.min(PAGE, listed.length - pages * PAGE)} more of {listed.length - pages * PAGE}
        </Button>}
      </section>}
      {list === 'members' && <section className={s.lookPanel} aria-label="Members">
        <h2>Members</h2>
        {members.map((item) => <Row key={item.id} title={item.name}
          subline={item.membership === 'active' ? item.subscription ? paymentLabel(item.subscription) : 'No paid plan' : paymentLabel(item.membership)}
          onClick={() => setSelected(item.id)} />)}
        {members.length === 0 && <p>No members match this search.</p>}
      </section>}
      {member && <section ref={detail} className={s.member} key={member.id} aria-label={member.name + ' payments'}>
        <h2>{member.name}</h2>
        {member.paid_until && <p>Paid through {formatDate(member.paid_until)}</p>}
        {member.next_payment && <p>Next payment {formatDate(member.next_payment)}</p>}
        {owner && member.membership === 'active' && <MarkPaid member={member.id} actions={actions} />}
        <h3>Payments</h3>
        {payments.map((payment) => <PaymentHistory key={payment.id} payment={payment} actions={actions} longPlans={longPlans} testMode={testMode}
          duplicate={openDuplicate(payment, data.payments)} />)}
        {payments.length === 0 && <p>No payments yet.</p>}
        <h3>Early-exit charges</h3>
        {exits.map((exit) => <ExitFee key={exit.id} exit={exit} owner={owner} actions={actions} />)}
        {exits.length === 0 && <p>No early-exit charges.</p>}
      </section>}
    </div>
  </div>;
}

export function Component() {
  const space = useSpace();
  const user = useAuth().user?.id;
  const client = useQueryClient();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const overview = useAdminPayments(space.id, user, allowed);
  const reconciliation = useLatestReconciliation(space.id, allowed);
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
    {!allowed ? <p className={s.body}>Only the Space owner and admins can see payments.</p>
      : notLoaded(overview) ? <div className={s.body}><LoadError what="the payments" reads={[overview]} /></div>
        : overview.data && !above ? <>
          {reconciliation.isError
            ? <section className={s.body} aria-label="Nightly check with Paystack">
                <h2>Nightly check with Paystack</h2>
                <p role="alert">Couldn’t load the reconciliation report.</p>
                <Button type="button" variant="secondary" disabled={reconciliation.isFetching}
                  onClick={() => { void reconciliation.refetch(); }}>
                  Retry reconciliation
                </Button>
              </section>
            : <ReconciliationReport report={reconciliation.data} />}
          {longPlans && <MemberPlans spaceId={space.id} owner={space.role === 'owner'} />}
          <PaymentsScreen data={overview.data} owner={space.role === 'owner'} actions={actions} onExport={download} longPlans={longPlans}
            testMode={usesTestPayments(import.meta.env.VITE_PAYSTACK_PUBLIC_KEY)} />
        </>
          : <div className={s.body}><ScreenSkeleton label="Loading payments" hero={false} rows={6} /></div>}
  </>;
}
