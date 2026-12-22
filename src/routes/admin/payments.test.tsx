import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminPaymentsCsv } from '../../lib/adminPayments';
import { samplePayments } from '../dev/paymentsFixture';
import { PaymentsScreen } from './Payments';

afterEach(cleanup);

it('allows only the owner to mark a membership paid', async () => {
  const mark = vi.fn(async () => undefined);
  const actions = { mark, refund: vi.fn(), settle: vi.fn() };
  const { rerender } = render(<PaymentsScreen data={samplePayments} owner={false} actions={actions} onExport={vi.fn()} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /Mariam/ }));
  expect(screen.queryByText('Mark membership paid')).toBeNull();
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

describe('PAY-05: the nightly check with Paystack on Admin Payments (audit, 6 Dec)', () => {
  it('says when everything matches, and lists a payment Paystack has that WMT lacks', async () => {
    const { ReconciliationReport } = await import('./Payments');
    const base = { id: 'r1', run_at: '2027-03-10T00:30:00Z', paystack_count: 12, wmt_count: 12, missing_in_paystack: [], amount_mismatch: [] };
    const { rerender } = render(<ReconciliationReport report={{ ...base, ok: true, missing_in_wmt: [] }} />);
    expect(screen.getByText(/Everything matches: 12 on Paystack, 12 in WMT\./)).toBeTruthy();
    rerender(<ReconciliationReport report={{ ...base, ok: false, wmt_count: 11, missing_in_wmt: [{ reference: 'wmt_abc123', amount_kobo: 500000, paid_at: '2027-03-09T18:00:00Z' }] }} />);
    expect(screen.getByText('1 to look at.', { exact: false })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Paid on Paystack, missing in WMT (1)' })).toBeTruthy();
    expect(screen.getByText('wmt_abc123')).toBeTruthy();
    rerender(<ReconciliationReport report={null} />);
    expect(screen.getByText(/No check has run yet/)).toBeTruthy();
  });
});

describe('F-09: status differences in the nightly check with Paystack', () => {
  it('lists a payment whose status differs, and one whose invoice is still open, and counts them', async () => {
    const { ReconciliationReport } = await import('./Payments');
    render(<ReconciliationReport report={{
      id: 'r2', run_at: '2027-04-11T00:32:00Z', paystack_count: 3, wmt_count: 3, ok: false,
      missing_in_wmt: [], missing_in_paystack: [], amount_mismatch: [],
      status_mismatch: [
        { reference: 'wmt_rev1', paystack_status: 'reversed', wmt_status: 'success', invoice_status: 'paid' },
        { reference: 'wmt_inv1', paystack_status: 'success', wmt_status: 'success', invoice_status: 'open' },
      ],
    }} />);
    expect(screen.getByText('2 to look at.', { exact: false })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Different status (2)' })).toBeTruthy();
    expect(screen.getByText(/Paystack reversed, WMT paid$/)).toBeTruthy();
    expect(screen.getByText(/Paystack paid, WMT paid, invoice open$/)).toBeTruthy();
  });
});

describe('PAY-05: possible duplicates in the nightly check with Paystack', () => {
  it('lists the second payment with the one it may duplicate, and counts it', async () => {
    const { ReconciliationReport } = await import('./Payments');
    render(<ReconciliationReport report={{
      id: 'r3', run_at: '2027-04-11T00:32:00Z', paystack_count: 2, wmt_count: 2, ok: false,
      missing_in_wmt: [], missing_in_paystack: [], amount_mismatch: [], status_mismatch: [],
      possible_duplicate: [{ reference: 'wmt_second', amount_kobo: 500000, paid_at: '2027-04-10T09:05:00Z', other_reference: 'wmt_first' }],
    }} />);
    expect(screen.getByText('1 to look at.', { exact: false })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Possible duplicates (1)' })).toBeTruthy();
    expect(screen.getByText('wmt_second').closest('li')?.textContent).toContain('₦5,000.00, after wmt_first');
  });
});

describe('F18-11: a payment that arrived after the member cancelled', () => {
  it('is flagged on Admin Payments for a refund by hand, and can be refunded', async () => {
    const actions = { mark: vi.fn(), refund: vi.fn(), settle: vi.fn() };
    const data = { ...samplePayments, payments: samplePayments.payments.map((p) => ({ ...p, after_cancel: true })) };
    render(<PaymentsScreen data={data} owner={false} testMode actions={actions} onExport={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toContain('1 payment arrived after the member cancelled');
    await userEvent.setup().click(screen.getByRole('button', { name: /Mariam/ }));
    expect(screen.getByText(/Paid after the member cancelled\. It didn't restart her membership: refund it by hand\./)).toBeTruthy();
    expect(screen.getByText('Refund payment')).toBeTruthy();
  });
});

describe('F18-12: two checkouts open at once, both paid', () => {
  it('says which payment to refund, and clears once it is refunded', async () => {
    const actions = { mark: vi.fn(), refund: vi.fn(), settle: vi.fn() };
    const data = { ...samplePayments, payments: samplePayments.payments.map((p) => ({ ...p, possible_duplicate: true, duplicate: true })) };
    const view = render(<PaymentsScreen data={data} owner={false} testMode actions={actions} onExport={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe("1 payment was made twice for the same month. Refund the second by hand from the member's payments.");
    await userEvent.setup().click(screen.getByRole('button', { name: /Mariam/ }));
    expect(screen.getByText("Paid twice: two checkouts were open. This one didn't add a month: refund it by hand.")).toBeTruthy();
    expect(screen.queryByText('Possible duplicate payment.')).toBeNull();
    expect(screen.getByText('Refund payment')).toBeTruthy();
    view.rerender(<PaymentsScreen data={{ ...data, payments: data.payments.map((p) => ({ ...p, status: 'reversed', refundable: false, refund: 'processed' })) }} owner={false} testMode actions={actions} onExport={vi.fn()} />);
    expect(screen.queryByText(/made twice for the same month/)).toBeNull();
    expect(screen.queryByText(/Paid twice/)).toBeNull();
  });
});
