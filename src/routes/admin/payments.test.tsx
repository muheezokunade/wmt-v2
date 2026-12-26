import { membershipLabel, type AdminMember } from '../../lib/adminMembers';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminPaymentsCsv, memberStanding, toSortOut } from '../../lib/adminPayments';
import { samplePayments } from '../dev/paymentsFixture';
import { MemoryRouter } from 'react-router-dom';
import { PaymentsScreen as Screen, SortOut } from './Payments';

const PaymentsScreen = (props: Parameters<typeof Screen>[0]) => <MemoryRouter><Screen {...props} /></MemoryRouter>;
const item = (text: string) => screen.getByText(text).closest('li')!;

afterEach(cleanup);

describe('NO-EXIT-CHARGE: what an admin sees agrees with the member’s own page', () => {
  const NOW = Date.parse('2026-12-23T10:00:00Z');
  const actions = { mark: vi.fn(), refund: vi.fn(), settle: vi.fn() };
  const person = { ...samplePayments.members[0]!, id: 'p1', name: 'Sample', membership: 'active', subscription: 'active', paid_until: '2099-01-12T09:00:00Z', next_payment: '2099-01-12T09:00:00Z' };
  const show = async (over: object, exits: typeof samplePayments.exits = []) => {
    render(<PaymentsScreen data={{ members: [{ ...person, ...over }], payments: [], exits }} owner actions={actions} onExport={vi.fn()} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /^Sample/ }));
    return screen.getByRole('region', { name: 'Sample payments' }).textContent!;
  };
  it('gives the last paid day, and says nothing about a charge for leaving', async () => {
    const panel = await show({}, [{ ...samplePayments.exits[0]!, user: 'p1', amount: 0, voice_notes: 0 }]);
    expect(panel).toContain('Paid up to 11 Jan 2099');
    expect(panel).toContain('Next payment 12 Jan 2099');
    expect(panel).not.toMatch(/exit/i);
  });
  it('still shows a charge from before leaving was free', async () => {
    expect(await show({}, [{ ...samplePayments.exits[0]!, user: 'p1' }])).toContain('Early-exit charges');
  });
  it('gives no paid date once the membership has ended, as when they become an admin', async () => {
    const panel = await show({ subscription: 'ended' });
    expect(panel).toContain('No paid plan');
    expect(panel).not.toMatch(/2099/);
  });
  it('a member who cancelled keeps their access until its last day in Members, then it says ended', () => {
    const m = (over: object) => membershipLabel({ subscription_status: 'cancelled', current_period_end: null, trial_ends_at: null, ...over } as unknown as AdminMember, NOW);
    expect(m({ trial_ends_at: '2026-12-30T12:00:00Z' })).toEqual({ short: 'CANCELLED', long: 'Cancelled · access until 30 Dec' });
    expect(m({ trial_ends_at: '2026-12-01T12:00:00Z', current_period_end: '2027-01-12T09:00:00Z' }).long).toBe('Cancelled · access until 11 Jan');
    expect(m({ current_period_end: '2026-12-20T09:00:00Z' }).long).toBe('Membership ended');
  });
  it('NEWCOMERS: a practice tick before 1 January says when the free days start, not "16 days left"; from that day, as before', () => {
    const m = (over: object, now = NOW) => membershipLabel({ subscription_status: 'trialing', current_period_end: null, trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01', ...over } as unknown as AdminMember, now);
    expect(m({})).toEqual({ short: 'TRIAL', long: 'Free trial · starts 1 Jan' });
    expect(m({}, Date.parse('2027-01-02T10:00:00Z')).long).toBe('Free days · 9 days left'); // FEE-DEADLINE's words (#864)
    expect(m({ free_from: null }).long).toBe('Free days · 19 days left');
  });
  it('NO-FEE: a member the owner made free reads "No fee" in Members, whatever her old subscription says', () => {
    const m = membershipLabel({ subscription_status: 'ended', current_period_end: null, trial_ends_at: null, fee_free: true } as unknown as AdminMember, NOW);
    expect(m).toEqual({ short: 'NO FEE', long: 'No fee' });
  });
});

it('allows only the owner to mark a membership paid', async () => {
  const mark = vi.fn(async () => undefined);
  const actions = { mark, refund: vi.fn(), settle: vi.fn() };
  const { rerender } = render(<PaymentsScreen data={samplePayments} owner={false} actions={actions} onExport={vi.fn()} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /Mariam/ }));
  expect(screen.queryByText('Mark membership paid')).toBeNull();
  expect(screen.getByText('Only the owner can mark someone paid.')).toBeTruthy();
  // Leaving is free: the old charges show only when there is one.
  expect(screen.queryByRole('heading', { name: 'Early-exit charges' })).toBeNull();
  rerender(<PaymentsScreen data={samplePayments} owner actions={actions} onExport={vi.fn()} />);
  await user.click(screen.getByText('Mark membership paid'));
  await user.type(screen.getByLabelText('Payment reference'), 'receipt-test');
  await user.click(screen.getByRole('button', { name: 'Mark paid' }));
  expect(await screen.findByText('Membership payment recorded.')).toBeTruthy();
  expect(mark).toHaveBeenCalledWith('mariam', 'receipt-test');
});

it('escapes CSV cells including spreadsheet formulas and preserves numeric minor units', () => {
  const data = { ...samplePayments, members: samplePayments.members.map((member) => ({ ...member, name: '=Name,"Q"' })) };
  const csv = adminPaymentsCsv(data);
  expect(csv).toContain("Membership\",\"'=Name,\"\"Q\"\"\"");
  expect(csv).toContain(',500000,"NGN",');
  expect(csv).toContain('"Early-exit fee"');
});

const REPORT = { id: 'r1', run_at: '2027-03-10T00:30:00Z', paystack_count: 12, wmt_count: 12, missing_in_wmt: [], missing_in_paystack: [], amount_mismatch: [] };

describe('M-61: the nightly check with Paystack (PAY-05, F-09)', () => {
  it('is one line when everything matches, and before the first check', () => {
    const { rerender } = render(<SortOut report={{ ...REPORT, ok: true }} />);
    expect(screen.getByRole('status').textContent).toBe('Checked 10 Mar, 1:30am. All payments match.');
    expect(screen.queryByRole('heading')).toBeNull();
    rerender(<SortOut report={null} />);
    expect(screen.getByText('No check with Paystack has run yet. It runs every night at 1:30am.')).toBeTruthy();
  });

  it('counts what is waiting, and gives each one its amount, what it means and one next step', () => {
    render(<SortOut report={{ ...REPORT, ok: false,
      missing_in_wmt: [{ reference: 'wmt_abc123', amount_kobo: 500000, paid_at: '2027-03-09T18:00:00Z' }],
      status_mismatch: [
        { reference: 'wmt_rev1', paystack_status: 'reversed', wmt_status: 'success', invoice_status: 'paid' },
        { reference: 'wmt_inv1', paystack_status: 'success', wmt_status: 'success', invoice_status: 'open' },
      ],
      possible_duplicate: [{ reference: 'wmt_second', amount_kobo: 500000, paid_at: '2027-04-10T09:05:00Z', other_reference: 'wmt_first' }],
    }} />);
    expect(screen.getByRole('heading').textContent).toBe('To sort out 4');
    const missing = item('Paid on Paystack, not recorded here');
    expect(missing).toBe(screen.getAllByRole('listitem')[0]);
    expect(missing.textContent).toContain('We don’t know who paid');
    expect(missing.textContent).toContain('₦5,000.00 · 9 Mar 2027');
    expect(missing.querySelector('a')?.getAttribute('href')).toBe('https://dashboard.paystack.com/#/transactions');
    expect(item('Paystack says reversed, we say paid')).toBeTruthy();
    expect(item('Paystack says paid, we say paid').textContent).toContain('Its invoice is open.');
    expect(item('May have paid twice').textContent).toContain('The other is wmt_first.');
  });

  it('names the member, opens them, and copies the reference', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    render(<SortOut report={{ ...REPORT, ok: false, possible_duplicate: [{ reference: 'fixture-payment', amount_kobo: 500000 }] }}
      payments={samplePayments.payments} names={new Map([['mariam', 'Mariam']])} onMember={open} />);
    await user.click(screen.getByRole('button', { name: 'Copy the reference fixture-payment' }));
    expect(await navigator.clipboard.readText()).toBe('fixture-payment');
    expect(await screen.findByText('Copied')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Open Mariam' }));
    expect(open).toHaveBeenCalledWith('mariam');
  });

  it('leaves out what has been put right since, never suggests Mark paid for a payment we hold as pending, and lists each once', () => {
    const paid = samplePayments.payments[0]!;
    const report = { ...REPORT, ok: false, missing_in_wmt: [{ reference: 'fixture-payment', amount_kobo: 500000 }],
      possible_duplicate: [{ reference: 'fixture-payment', amount_kobo: 500000 }] };
    expect(toSortOut([{ ...paid, status: 'reversed' }], report)).toEqual([]);
    expect(toSortOut([paid], { ...report, possible_duplicate: [] })).toEqual([]);
    const [pending, ...rest] = toSortOut([{ ...paid, status: 'pending' }], report);
    expect(rest).toEqual([]);
    expect(pending).toMatchObject({ user: 'mariam', what: 'Paid on Paystack, still pending here', urgent: true, action: 'paystack' });
    expect(pending?.why).toContain('Mark paid won’t take this reference');
  });

  it.each(['failed', 'abandoned'])('puts a payment Paystack took and we hold as %s with the urgent ones: the member may be locked out', (status) => {
    const paid = samplePayments.payments[0]!;
    const items = toSortOut([{ ...paid, id: 'twice', reference: 'twice', duplicate: true }, { ...paid, status }], { ...REPORT, ok: false,
      status_mismatch: [{ reference: paid.reference, paystack_status: 'success', wmt_status: status, invoice_status: 'open' }] });
    expect(items.map((i) => i.what)).toEqual([`Paid on Paystack, ${status} here`, 'Paid twice']);
    expect(items[0]).toMatchObject({ user: 'mariam', urgent: true, action: 'paystack' });
    expect(items[0]!.why).toContain('They may be without access');
  });

  it('leaves a reversed payment where it was: nobody is waiting for access', () => {
    const [reversed] = toSortOut([], { ...REPORT, ok: false, status_mismatch: [{ reference: 'r', paystack_status: 'reversed', wmt_status: 'success', invoice_status: 'paid' }] });
    expect(reversed).toMatchObject({ what: 'Paystack says reversed, we say paid', urgent: false });
  });

  it('puts a dispute waiting for an answer with the urgent ones, and not one that is with the bank', () => {
    const paid = samplePayments.payments[0]!;
    const twice = { ...paid, id: 'b', reference: 'b', duplicate: true };
    expect(toSortOut([twice, { ...paid, dispute: 'awaiting-merchant-feedback' }], null).map((i) => i.what)).toEqual(['Dispute to answer', 'Paid twice']);
    for (const dispute of ['awaiting-bank-feedback', 'resolved: merchant-accepted']) expect(toSortOut([{ ...paid, dispute }], null)).toEqual([]);
  });
});

describe('M-62: who needs attention', () => {
  const NOW = Date.parse('2026-12-22T10:00:00Z');
  const member = { ...samplePayments.members[0]!, paid_until: '2026-12-20', next_payment: null };
  const at = (over: object) => { const m = memberStanding({ ...member, ...over }, (iso) => iso.slice(5, 10), NOW); return [m.word, m.tone, m.fact]; };
  it('says the status, and the date that matters', () => {
    expect(at({ subscription: 'blocked' })).toEqual(['Blocked', 'bad', 'Due since 12-20']);
    expect(at({ subscription: 'past_due', paid_until: null })).toEqual(['Past due', 'warn', 'First payment due']);
    expect(at({ subscription: 'active', paid_until: '2027-01-21' })).toEqual(['Paid', 'ok', 'Paid up to 01-20']);
    expect(at({ subscription: 'active', next_payment: '2026-12-28' })).toEqual(['Paid', 'ok', 'Has until 12-28 to pay']);
    expect(at({ subscription: 'cancelled', paid_until: '2027-01-21' })).toEqual(['Cancelled', 'quiet', 'Access until 01-20']);
    expect(at({ subscription: 'cancelled', paid_until: '2026-12-22T20:00:00Z' })).toEqual(['Cancelled', 'quiet', 'Access until 12-22']);
    expect(at({ subscription: 'trialing', paid_until: null })).toEqual(['Trial', 'quiet', '']);
    expect(at({ subscription: null, paid_until: null })).toEqual(['No paid plan', 'quiet', '']);
    expect(at({ membership: 'left', subscription: 'blocked' })).toEqual(['Left', 'quiet', '']);
  });
  it('lists blocked, past due and cancelled first, and counts the ones to act on', () => {
    const people = ['active', null, 'cancelled', 'past_due', 'blocked'].map((subscription, i) => ({ ...member, id: `m${i}`, name: `Member ${i}`, subscription }));
    render(<PaymentsScreen data={{ members: people, payments: [], exits: [] }} owner={false} actions={{ mark: vi.fn(), refund: vi.fn(), settle: vi.fn() }} onExport={vi.fn()} />);
    expect(screen.getByText('2 need attention')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Member/ }).map((row) => /Member \d/.exec(row.textContent!)![0])).toEqual(['Member 4', 'Member 3', 'Member 2', 'Member 0', 'Member 1']);
  });
});

describe('F18-11: a payment that arrived after the member cancelled', () => {
  it('is flagged on Admin Payments for a refund by hand, and can be refunded', async () => {
    const actions = { mark: vi.fn(), refund: vi.fn(), settle: vi.fn() };
    const data = { ...samplePayments, payments: samplePayments.payments.map((p) => ({ ...p, after_cancel: true })) };
    render(<PaymentsScreen data={data} owner={false} testMode actions={actions} onExport={vi.fn()} />);
    expect(item('Paid after cancelling').textContent).toContain('Mariam');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Mariam' }));
    expect(screen.getByText(/Paid after the member cancelled\. It didn't restart the membership: refund it by hand\./)).toBeTruthy();
    expect(screen.getByText('Refund payment')).toBeTruthy();
  });
});

describe('F18-12: two checkouts open at once, both paid', () => {
  it('says which payment to refund, and clears once it is refunded', async () => {
    const actions = { mark: vi.fn(), refund: vi.fn(), settle: vi.fn() };
    const data = { ...samplePayments, payments: samplePayments.payments.map((p) => ({ ...p, possible_duplicate: true, duplicate: true })) };
    const view = render(<PaymentsScreen data={data} owner={false} testMode actions={actions} onExport={vi.fn()} />);
    expect(item('Paid twice').textContent).toContain('this one didn’t add a month');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Mariam' }));
    expect(screen.getByText("Paid twice: two checkouts were open. This one didn't add a month: refund it by hand.")).toBeTruthy();
    expect(screen.queryByText('Possible duplicate payment.')).toBeNull();
    expect(screen.getByText('Refund payment')).toBeTruthy();
    view.rerender(<PaymentsScreen data={{ ...data, payments: data.payments.map((p) => ({ ...p, status: 'reversed', refundable: false, refund: 'processed' })) }} owner={false} testMode actions={actions} onExport={vi.fn()} />);
    expect(screen.queryByRole('heading', { name: /To sort out/ })).toBeNull();
    expect(screen.queryByText(/Paid twice/)).toBeNull();
  });
});
