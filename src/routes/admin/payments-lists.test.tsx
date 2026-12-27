import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminPaymentsCsv, filterPayments, openDuplicate, toSortOut, type AdminPayment } from '../../lib/adminPayments';
import { previewPayments as data, samplePayments } from '../dev/paymentsFixture';
import { MemoryRouter } from 'react-router-dom';
import { PaymentsScreen } from './Payments';

afterEach(cleanup);
const actions = () => ({ mark: vi.fn(), refund: vi.fn(async () => 'processing'), settle: vi.fn() });
const show = (props = {}) => render(<MemoryRouter><PaymentsScreen data={data} owner={false} actions={actions()} onExport={vi.fn()} {...props} /></MemoryRouter>);
const lists = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('radio', { name: 'Payments' }));
const rows = () => within(screen.getByRole('region', { name: 'Payments' })).queryAllByRole('button').map((row) => row.textContent ?? '');

describe('A-03: payments across every member', () => {
  it('opens on the members, and lists and counts the payments behind each filter', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getByRole('radio', { name: 'Members' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('button', { name: /^All payments/ })).toBeNull();
    await lists(user);
    for (const [filter, references] of [
      ['All payments 7', 7], ['Possible duplicates 1', 1], ['Refunds 1', 1], ['Disputes 1', 1], ['Pending or failed 2', 2],
    ] as const) {
      await user.click(screen.getByRole('button', { name: filter }));
      expect(rows()).toHaveLength(references);
    }
    expect(rows()[0]).toContain('Safiyyah');
    expect(rows()[1]).toContain('Failed');
  });

  it('finds a payment by its reference, and opens the member it belongs to with the refund form', async () => {
    const user = userEvent.setup();
    const act = actions();
    show({ actions: act, testMode: true });
    await lists(user);
    await user.click(screen.getByRole('button', { name: 'All payments 7' }));
    await user.type(screen.getByLabelText('Find a member'), 'fixture-SECOND');
    expect(rows()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: /Halimah.*Possible duplicate/ }));
    const member = screen.getByRole('region', { name: 'Halimah payments' });
    expect(within(member).getAllByText('Possible duplicate payment.')).toHaveLength(1);
    await user.click(within(member).getAllByText('Refund payment')[0]!);
    await user.type(within(member).getAllByLabelText('Refund reason')[0]!, 'Paid twice');
    await user.click(within(member).getAllByRole('button', { name: 'Request full refund' })[0]!);
    expect(act.refund).toHaveBeenCalledWith('twice-2', 'Paid twice');
    expect(await within(member).findByText('Refund requested. The status will update when Paystack responds.')).toBeTruthy();
  });

  it('an opened member shows the same status as the list', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getAllByRole('button', { name: /Safiyyah.*Blocked/ })[0]!);
    expect(within(screen.getByRole('region', { name: 'Safiyyah payments' })).getByText('Blocked')).toBeTruthy();
  });

  // REFUND-UI (second audit): the payments Worker refunds test payments only, so with live money the button always failed.
  it('REFUND-UI: with live payments there is no refund button, only the steps in Paystack', async () => {
    const user = userEvent.setup();
    show();
    await lists(user);
    await user.click(screen.getByRole('button', { name: 'All payments 7' }));
    await user.type(screen.getByLabelText('Find a member'), 'fixture-SECOND');
    await user.click(screen.getByRole('button', { name: /Halimah.*Possible duplicate/ }));
    const member = screen.getByRole('region', { name: 'Halimah payments' });
    expect(within(member).queryByText('Refund payment')).toBeNull();
    expect(within(member).queryByRole('button', { name: 'Request full refund' })).toBeNull();
    await user.click(within(member).getAllByText('How to refund this in Paystack')[0]!);
    const steps = within(member).getAllByRole('list', { name: 'Refund steps' })[0]!;
    expect(within(steps).getAllByRole('listitem')).toHaveLength(5);
    expect(steps.textContent).toContain('Look in Refunds for “Needs attention”');
    expect(steps.textContent).toContain('fixture-second');
    expect(steps.textContent).toContain('full amount');
    expect(within(steps).getByRole('link', { name: 'Paystack' }).getAttribute('href')).toBe('https://dashboard.paystack.com/#/transactions');
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    show({ data: samplePayments });
    await lists(user);
    await user.click(screen.getByRole('button', { name: 'Disputes 0' }));
    expect(screen.getByText('Nothing here.')).toBeTruthy();
    await user.type(screen.getByLabelText('Find a member'), 'nobody');
    expect(screen.getByText('No payments match this search.')).toBeTruthy();
  });

  it('shows 20 at a time', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 45 }, (_, n) => ({ ...samplePayments.payments[0]!, id: 'p' + n, reference: 'many-' + n }));
    show({ data: { ...samplePayments, payments: many } });
    await lists(user);
    await user.click(screen.getByRole('button', { name: 'All payments 45' }));
    expect(rows()).toHaveLength(21);
    await user.click(screen.getByRole('button', { name: 'Show 20 more of 25' }));
    await user.click(screen.getByRole('button', { name: 'Show 5 more of 5' }));
    expect(rows()).toHaveLength(45);
  });
});

describe('A-03: the duplicate flag', () => {
  const pair = filterPayments(data.payments, 'all').filter((p) => p.user === 'halimah') as [AdminPayment, AdminPayment];
  it('stands while both payments do, and clears when either one is refunded', () => {
    const [second, first] = pair;
    expect(openDuplicate(second, pair)).toBe(true);
    expect(openDuplicate(first, pair)).toBe(false);
    expect(openDuplicate(second, [second, { ...first, status: 'reversed' }])).toBe(false);
    const refunded = { ...second, status: 'reversed' };
    expect(openDuplicate(refunded, [refunded, first])).toBe(false);
  });
  it('stands for a payment flagged as the second of two open checkouts, however far apart, and only for that one', () => {
    const [second, first] = pair;
    const flagged = { ...second, possible_duplicate: false, duplicate: true };
    const older = { ...first, recorded_at: '2026-11-12T09:00:00Z' };
    expect(openDuplicate(flagged, [flagged, older])).toBe(true);
    expect(openDuplicate({ ...older, possible_duplicate: true }, [flagged, older])).toBe(false);
    expect(openDuplicate({ ...flagged, status: 'reversed' }, [flagged, older])).toBe(false);
  });
  it('ignores another member, another kind of payment and an older month', () => {
    const [second, first] = pair;
    for (const other of [{ ...first, user: 'mariam' }, { ...first, kind: 'donation' }, { ...first, recorded_at: '2026-11-12T09:00:00Z' }]) {
      expect(openDuplicate(second, [second, other])).toBe(false);
    }
  });
});

it('A-03: the CSV says who recorded a payment, and marks disputes, duplicates and late payments', () => {
  const csv = adminPaymentsCsv({ ...data, payments: data.payments.map((p) => p.id === 'payment-test' ? { ...p, manual: true, after_cancel: true } : p) });
  const lines = csv.trimEnd().split('\r\n');
  const columns = lines[0]!.split(',').length;
  expect(lines[0]).toContain('"Settlement","Recorded by","Dispute","Possible duplicate","Paid after cancelling"');
  expect(lines.every((line) => line.split(',').length === columns)).toBe(true);
  const row = (reference: string) => lines.find((line) => line.includes(`"${reference}"`))!;
  expect(row('fixture-second')).toMatch(/"paystack","","yes",""$/);
  expect(row('fixture-first')).toMatch(/"paystack","","",""$/);
  expect(row('fixture-disputed')).toMatch(/"paystack","awaiting-merchant-feedback","",""$/);
  expect(row('fixture-payment')).toMatch(/"owner","","","yes"$/);
});

describe('LAUNCH-EVENING: a transfer the owner marked paid by hand, that then arrives', () => {
  const base = samplePayments.payments[0]!;
  const hand = { ...base, id: 'hand', reference: 'HAND-0001', manual: true, refundable: false, recorded_at: '2026-12-30T20:00:00Z' };
  const late = { ...base, id: 'late', reference: 'wmt_late', duplicate: true, possible_duplicate: true, recorded_at: '2026-12-30T21:00:00Z' };
  const actions = { mark: vi.fn(), refund: vi.fn(), settle: vi.fn() };
  const open = async (payments: AdminPayment[], members = samplePayments.members) => {
    const user = userEvent.setup();
    render(<MemoryRouter><PaymentsScreen data={{ ...samplePayments, members, payments }} owner actions={actions} onExport={vi.fn()} /></MemoryRouter>);
    // PAYMENTS-ACTIVE: someone inactive is under the closed "Inactive" row.
    if (!screen.queryByRole('button', { name: /^Mariam/ })) await user.click(screen.getByRole('button', { name: /^Inactive/ }));
    await user.click(screen.getByRole('button', { name: /^Mariam/ }));
    return user;
  };

  it('says it is most likely the same money, never that they paid twice', async () => {
    await open([late, hand]);
    expect(screen.getAllByText(/^The owner marked HAND-0001 paid by hand, then this came from Paystack\. If it’s the same money, they’ve paid once: don’t refund it\./).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Paid twice/)).toBeNull();
    expect(toSortOut([late, hand], null)[0]!.what).toBe('Marked paid by hand, then arrived');
    // Two that both came through Paystack are still paid twice.
    expect(toSortOut([late, { ...hand, manual: false }], null)[0]!.what).toBe('Paid twice');
  });

  it('warns before marking paid while a Paystack payment is on its way, and not for an old one', async () => {
    const pending = { ...base, id: 'p', reference: 'wmt_p', status: 'pending', refundable: false, recorded_at: new Date(Date.now() - 3_600_000).toISOString() };
    const user = await open([pending]);
    await user.click(screen.getByText('Mark membership paid'));
    expect(screen.getByText(/^They started paying ₦5,000\.00 with Paystack on .*, and it hasn’t arrived\. If that’s the money you mean, wait/)).toBeTruthy();
    cleanup();
    await open([{ ...pending, recorded_at: new Date(Date.now() - 3 * 86_400_000).toISOString() }]);
    expect(screen.queryByText(/^They started paying/)).toBeNull();
  });

  it('typing that payment’s reference says nothing was marked paid', async () => {
    actions.mark.mockRejectedValueOnce({ message: 'payment_reference_in_use' });
    const user = await open([base]);
    await user.click(screen.getByText('Mark membership paid'));
    await user.type(screen.getByLabelText('Payment reference'), 'wmt_late');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^That reference is already in WMT, so this didn’t mark anything paid\./);
  });

  it('someone inactive has no next payment', async () => {
    const until = new Date(Date.now() + 20 * 86_400_000).toISOString();
    await open([base], [{ ...samplePayments.members[0]!, membership: 'deactivated', subscription: 'paused', paid_until: until, next_payment: until }]);
    expect(screen.getByText('Nothing is charged while they’re inactive. The paid time they had left is kept for when they come back.')).toBeTruthy();
    expect(screen.queryByText(/^Next payment \d/)).toBeNull();
    expect(screen.queryByText(/^Paid until/)).toBeNull();
  });

  it('PAYMENTS-ACTIVE: "Active members" counts as Admin › Members does; the rest are under a closed "Inactive" row; search finds both', async () => {
    const user = userEvent.setup();
    const one = samplePayments.members[0]!;
    const members = [
      { ...one, id: 'm1', name: 'Mariam' }, { ...one, id: 'm2', name: 'Amina' },
      { ...one, id: 'm3', name: 'Halimah', membership: 'deactivated', subscription: 'paused' },
      { ...one, id: 'm4', name: 'Yusuf', membership: 'left', subscription: 'ended' },
    ];
    render(<MemoryRouter><PaymentsScreen data={{ ...samplePayments, members, payments: [] }} owner actions={actions} onExport={vi.fn()} /></MemoryRouter>);
    const list = within(screen.getByRole('region', { name: 'Members' }));
    expect(list.getByRole('heading', { level: 2 }).textContent).toBe('Active members 2');
    const fold = list.getByRole('button', { name: /^Inactive 2/ });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(list.queryByRole('button', { name: /^Halimah/ })).toBeNull();
    await user.click(fold);
    expect(list.getByRole('button', { name: /^Halimah/ }).textContent).toContain('Inactive');
    expect(list.getByRole('button', { name: /^Yusuf/ }).textContent).toContain('Left');
    await user.click(fold);
    await user.type(screen.getByLabelText('Find a member'), 'yus');
    expect(list.getByRole('button', { name: /^Yusuf/ })).toBeTruthy();
    expect(list.getByText('1 match this search')).toBeTruthy();
    // The search keeps the list open, so the row offers no "Hide", and a tap doesn't change it.
    expect(fold.textContent).not.toContain('Hide');
    await user.click(fold);
    expect(list.getByRole('button', { name: /^Yusuf/ })).toBeTruthy();
    await user.clear(screen.getByLabelText('Find a member'));
    expect(fold.textContent).toContain('Show');
  });
});
