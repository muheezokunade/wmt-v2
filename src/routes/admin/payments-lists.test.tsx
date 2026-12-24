import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminPaymentsCsv, filterPayments, openDuplicate, type AdminPayment } from '../../lib/adminPayments';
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
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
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
