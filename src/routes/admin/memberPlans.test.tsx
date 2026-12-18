import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as membership from '../../lib/membership';
import { MemberPlans } from './MemberPlans';

// PLANS-01: Admin → Payments → Plans.
vi.mock('../../lib/membership', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/membership')>();
  return { ...real, fetchPlanChoices: vi.fn(), fetchPlanHistory: vi.fn(), saveMemberPlans: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const plan = (months: number, amount_kobo: number) => ({ id: `plan-${months}`, months, amount_kobo, currency: 'NGN' });
function show(owner = true) {
  vi.mocked(membership.fetchPlanChoices).mockResolvedValue({ on: true, plans: [plan(1, 500000), plan(3, 1350000), plan(12, 5000000)],
    mine: null, next: null, first_payment: false });
  vi.mocked(membership.fetchPlanHistory).mockResolvedValue([
    { at: '2026-12-18T08:00:00Z', actor_name: 'Muheez', months: 12, from_kobo: null, to_kobo: 5000000, currency: 'NGN' },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemberPlans spaceId="space-1" owner={owner} /></QueryClientProvider>);
}

describe('PLANS-01: the owner sets the prices', () => {
  it('shows each price, its price a month and saving, and the history', async () => {
    show();
    expect(await screen.findByLabelText('3 months, in naira')).toHaveProperty('value', '13500');
    expect(screen.getByLabelText('6 months, in naira')).toHaveProperty('value', '');
    expect(screen.getByText('₦4,500 a month · Save 10%')).toBeTruthy();
    expect(screen.getByText('Off: members can’t choose it.')).toBeTruthy();
    expect(screen.getByText('₦4,167 a month · 2 months free')).toBeTruthy();
    expect(screen.getByText(/Muheez · 12 months: off → ₦50,000/)).toBeTruthy();
  });

  it('saves all three in kobo, empty as off', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.saveMemberPlans).mockResolvedValue();
    show();
    const six = await screen.findByLabelText('6 months, in naira');
    await user.type(six, '26,000');
    await user.clear(screen.getByLabelText('12 months, in naira'));
    await user.click(screen.getByRole('button', { name: 'Save plans' }));
    expect(membership.saveMemberPlans).toHaveBeenCalledWith('space-1', [
      { months: 3, amount_kobo: 1350000 }, { months: 6, amount_kobo: 2600000 }, { months: 12, amount_kobo: null },
    ]);
    expect((await screen.findByRole('status')).textContent).toContain('members already on a plan keep its price');
  });

  it('explains a refused price', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.saveMemberPlans).mockRejectedValue(Object.assign(new Error('bad_price'), { reason: 'bad_price' }));
    show();
    await user.click(await screen.findByRole('button', { name: 'Save plans' }));
    expect((await screen.findByRole('alert')).textContent).toContain('no more than paying monthly');
  });

  it('admins see the prices but can\'t change them', async () => {
    show(false);
    expect(await screen.findByLabelText('3 months, in naira')).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: 'Save plans' })).toBeNull();
  });
});
