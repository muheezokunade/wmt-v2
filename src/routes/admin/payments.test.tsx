import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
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
