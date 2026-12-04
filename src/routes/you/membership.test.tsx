import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as membership from '../../lib/membership';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/membership', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/membership')>();
  return { ...real, isPaymentsConfigured: true, startCheckout: vi.fn(), openPopup: vi.fn(), fetchMembership: vi.fn(), verifyPayment: vi.fn().mockResolvedValue('applied') };
});
afterEach(() => vi.clearAllMocks());

const PLAN = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const ACTIVE: membership.Membership = {
  subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: inDays(30), next_charge_at: inDays(30) },
  plan: PLAN,
  card: { card_brand: 'visa', last4: '4081', channel: 'card' },
  payments: [{ id: 'p1', amount_kobo: 500000, currency: 'NGN', paid_at: new Date().toISOString(), channel: 'card' }],
};

function open(data: membership.Membership) {
  const view = renderApp('/you/membership');
  view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), data);
  return view;
}

describe('Membership: join and pay (PAY-02)', () => {
  it('a member who hasn\'t paid sees the price and Pay; closing Paystack early changes nothing', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockResolvedValue({ access_code: 'ACCESS_test', reference: 'wmt_abc' });
    vi.mocked(membership.openPopup).mockResolvedValue('closed');
    open({ subscription: null, plan: PLAN, card: null, payments: [] });
    expect(await screen.findByText('MEMBERSHIP · NOT PAID YET')).toBeTruthy();
    expect(screen.getByText('₦5,000')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pay ₦5,000' }));
    expect(membership.startCheckout).toHaveBeenCalledWith(TEST_SPACE.id);
    expect(membership.openPopup).toHaveBeenCalledWith('ACCESS_test');
    expect(await screen.findByText(/Payment not finished, so nothing has changed/)).toBeTruthy();
    expect(membership.fetchMembership).not.toHaveBeenCalled();
    expect(membership.verifyPayment).not.toHaveBeenCalled(); // closed early: nothing to verify
    expect(screen.getByText('Your payments and receipts show here.')).toBeTruthy();
  });

  it('after Paystack says paid, it waits for the verified webhook, then shows the new date', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockResolvedValue({ access_code: 'ACCESS_test', reference: 'wmt_abc' });
    vi.mocked(membership.openPopup).mockResolvedValue('paid');
    vi.mocked(membership.fetchMembership).mockResolvedValue(ACTIVE);
    open({ subscription: null, plan: PLAN, card: null, payments: [] });
    await user.click(await screen.findByRole('button', { name: 'Pay ₦5,000' }));
    expect(await screen.findByText(/^Payment received\. You're a member until/)).toBeTruthy();
    expect(membership.verifyPayment).toHaveBeenCalledWith('wmt_abc'); // PAY-08: verified on return
    expect(screen.getByText('MEMBERSHIP · ACTIVE')).toBeTruthy();
    expect(screen.getByText(/Visa ending 4081/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull();
  });

  it('paid up for more than a week: no Pay button', async () => {
    open(ACTIVE);
    expect(await screen.findByText('MEMBERSHIP · ACTIVE')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull();
    expect(screen.getByText(/Donations for missed days are separate from your membership/)).toBeTruthy();
  });

  it('says plainly when Paystack can\'t start the payment', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockRejectedValue(new membership.CheckoutError('server'));
    open({ subscription: null, plan: PLAN, card: null, payments: [] });
    await user.click(await screen.findByRole('button', { name: 'Pay ₦5,000' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing was charged');
    expect(membership.openPopup).not.toHaveBeenCalled();
  });
});

describe('membership helpers', () => {
  it('formats naira and knows when a member is paid up', async () => {
    const real = await vi.importActual<typeof import('../../lib/membership')>('../../lib/membership');
    expect(real.naira(500000)).toBe('₦5,000');
    expect(real.naira(150)).toBe('₦1.50');
    expect(real.paidUp(ACTIVE.subscription)).toBe(true);
    expect(real.paidUp({ ...ACTIVE.subscription!, current_period_end: inDays(3) })).toBe(false);
    expect(real.paidUp(null)).toBe(false);
  });

  it('waits for the membership to become active with a new end date, or gives up', async () => {
    const real = await vi.importActual<typeof import('../../lib/membership')>('../../lib/membership');
    const pending = { ...ACTIVE, subscription: null };
    const read = vi.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(ACTIVE);
    expect(await real.waitForActive(read, null, { tries: 3, everyMs: 0 })).toBe(ACTIVE);
    expect(read).toHaveBeenCalledTimes(2);
    const same = vi.fn().mockResolvedValue(ACTIVE);
    expect(await real.waitForActive(same, ACTIVE.subscription!.current_period_end, { tries: 2, everyMs: 0 })).toBeNull();
  });

  it('without a payments Worker in this build, it says payments are off', async () => {
    const real = await vi.importActual<typeof import('../../lib/membership')>('../../lib/membership');
    await expect(real.startCheckout('space')).rejects.toMatchObject({ reason: 'unavailable' });
  });
});
