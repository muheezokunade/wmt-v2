import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { reconciliationKey, type Reconciliation } from '../../lib/adminPayments';
import { samplePayments } from '../dev/paymentsFixture';
import { Component } from './Payments';

const reads = vi.hoisted(() => ({ overview: vi.fn(), report: vi.fn(), only: vi.fn() }));
vi.mock('../../app/space', () => ({ useSpace: () => ({ id: 'fixture-space', role: 'owner' }) }));
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { id: 'fixture-owner' } }) }));
vi.mock('../../lib/supabase', () => ({
  supabase: () => ({
    rpc: (fn: string) => {
      if (fn !== 'admin_payment_overview') throw new Error('Unexpected RPC: ' + fn);
      return reads.overview();
    },
    from: (table: string) => {
      if (table !== 'payment_reconciliations') throw new Error('Unexpected query: ' + table);
      return {
        eq(column: string, value: string) { reads.only(column, value); return this; },
        select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(), maybeSingle: reads.report,
      };
    },
  }),
}));

let client: QueryClient | undefined;
afterEach(() => {
  cleanup();
  client?.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])('F-09: reports a failed reconciliation read and retries it (cached report: %s)', async (cached) => {
  const network = vi.fn(async () => { throw new Error('Unexpected network request'); });
  vi.stubGlobal('fetch', network);
  reads.overview.mockResolvedValue({ data: samplePayments, error: null });
  const report: Reconciliation = {
    id: 'cached-report', run_at: '2027-03-10T00:30:00Z', paystack_count: 12, wmt_count: 12, ok: true,
    missing_in_wmt: [], missing_in_paystack: [], amount_mismatch: [],
  };
  reads.report.mockResolvedValueOnce({ data: null, error: new Error('Synthetic read failure') })
    .mockResolvedValue({ data: { ...report, id: 'new-report', paystack_count: 14, wmt_count: 14 }, error: null });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  if (cached) client.setQueryData(reconciliationKey('fixture-space'), report);
  render(<QueryClientProvider client={client}><MemoryRouter><Component /></MemoryRouter></QueryClientProvider>);

  expect((await screen.findByRole('alert')).textContent).toContain('We couldn’t load the reconciliation report. Check your connection and try again.');
  expect(screen.getByRole('button', { name: /Mariam/ })).toBeTruthy();
  expect(screen.queryByText(/Everything matches: 12/)).toBeNull();

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Retry reconciliation' }));

  expect(await screen.findByText(/Everything matches: 14 on Paystack, 14 in WMT\./)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(reads.report).toHaveBeenCalledTimes(2);
  // AUD-06: this Space's report, not whichever one is newest.
  expect(reads.only.mock.calls).toEqual([['space_id', 'fixture-space'], ['space_id', 'fixture-space']]);
  expect(network).not.toHaveBeenCalled();
});
