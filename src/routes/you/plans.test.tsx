import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as membership from '../../lib/membership';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// PLANS-01: 3, 6 and 12-month plans on Membership. Switched off, the page is exactly as before (membership.test.tsx).
vi.mock('../../lib/membership', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/membership')>();
  return { ...real, isPaymentsConfigured: true, startCheckout: vi.fn(), openPopup: vi.fn(), fetchMembership: vi.fn(),
    verifyPayment: vi.fn().mockResolvedValue('applied'), chooseNextPlan: vi.fn(), fetchExitQuote: vi.fn(), cancelMembership: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const PLAN = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const plan = (months: number, amount_kobo: number): membership.PlanOption => ({ id: `plan-${months}`, months, amount_kobo, currency: 'NGN' });
const PLANS = [plan(1, 500000), plan(3, 1350000), plan(6, 2600000), plan(12, 5000000)];
const TRIAL: membership.Membership = {
  subscription: { id: 's1', status: 'trialing', trial_ends_at: inDays(3), current_period_end: null, next_charge_at: null },
  plan: PLAN, card: null, payments: [],
};
const ACTIVE: membership.Membership = {
  subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: inDays(20), next_charge_at: inDays(20) },
  plan: PLAN, card: { card_brand: 'visa', last4: '4081', channel: 'card' }, payments: [],
};

function open(data: membership.Membership, choices: Partial<membership.PlanChoices>) {
  const view = renderApp('/you/membership');
  view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), data);
  view.queryClient.setQueryData(membership.planChoicesKey(TEST_SPACE.id, TEST_USER.id),
    { on: true, plans: PLANS, mine: PLANS[0]!, next: null, first_payment: false, ...choices } satisfies membership.PlanChoices);
  return view;
}

describe('PLANS-01: choosing a plan at the first payment', () => {
  it('offers every plan with its price a month and saving, monthly first', async () => {
    open(TRIAL, { first_payment: true });
    const group = await screen.findByRole('group', { name: 'Choose your plan' });
    expect(screen.getByRole('radio', { name: /Monthly/ })).toHaveProperty('checked', true);
    expect(group.textContent).toContain('₦4,500 a month');
    expect(group.textContent).toContain('Save 10%');
    expect(group.textContent).toContain('Save 17%');
    expect(screen.getByRole('button', { name: 'Pay ₦5,000' })).toBeTruthy();
  });

  it('pays for the plan she picks', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockResolvedValue({ access_code: 'ACCESS_test', reference: 'wmt_abc' });
    vi.mocked(membership.openPopup).mockResolvedValue('closed');
    open(TRIAL, { first_payment: true });
    await user.click(await screen.findByRole('radio', { name: /12 months/ }));
    expect(screen.getByText(/^Pay ₦50,000 today and your 12 months start on .* and run to .* can’t be refunded if you leave early\.$/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pay ₦50,000' }));
    expect(membership.startCheckout).toHaveBeenCalledWith(TEST_SPACE.id, fetch, '/v1/checkout', 'plan-12');
  });

  it('says so if the plan can\'t be chosen, and nothing was charged', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockRejectedValue(new membership.CheckoutError('plan'));
    open(TRIAL, { first_payment: true });
    await user.click(await screen.findByRole('radio', { name: /6 months/ }));
    await user.click(screen.getByRole('button', { name: 'Pay ₦26,000' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing was charged');
  });
});

describe('PLANS-01 with MT-05: a member under notice (a free Space now has a price)', () => {
  it('keeps the notice, and chooses her plan at her first payment', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockResolvedValue({ access_code: 'ACCESS_test', reference: 'wmt_abc' });
    vi.mocked(membership.openPopup).mockResolvedValue('closed');
    const notice: membership.Membership = { ...TRIAL, subscription: { ...TRIAL.subscription!, under_notice: true } };
    open(notice, { first_payment: true });
    expect(await screen.findByText(/Free for you until/)).toBeTruthy();
    expect(screen.getByText('MEMBERSHIP · FREE FOR NOW')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: /3 months/ }));
    expect(screen.getByText(/For 3 months\. Free for you until/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pay ₦13,500' }));
    expect(membership.startCheckout).toHaveBeenCalledWith(TEST_SPACE.id, fetch, '/v1/checkout', 'plan-3');
    expect(screen.getByText(/Leaving is free/)).toBeTruthy();
  });
});

describe('PLANS-01: moving to a longer plan', () => {
  it('offers only longer plans, from the next payment, with nothing charged now', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.chooseNextPlan).mockResolvedValue();
    open(ACTIVE, { mine: PLANS[1]! });
    const section = await screen.findByRole('region', { name: 'Your plan' });
    expect(section.textContent).toContain('3 months, ₦13,500 for 3 months.');
    expect(screen.queryByRole('radio', { name: /Monthly/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: /^3 months/ })).toBeNull();
    expect(section.textContent).toContain('Nothing is charged now.');
    await user.click(screen.getByRole('radio', { name: /6 months/ }));
    await user.click(screen.getByRole('button', { name: 'Move to 6 months' }));
    expect(membership.chooseNextPlan).toHaveBeenCalledWith(TEST_SPACE.id, 'plan-6');
  });

  it('shows the move, the next payment at the new price, and can keep her plan', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.chooseNextPlan).mockResolvedValue();
    open(ACTIVE, { next: PLANS[3]! });
    const next = await screen.findByRole('region', { name: 'Next payment' });
    expect(next.textContent).toContain('₦50,000 for 12 months on');
    await user.click(screen.getByRole('button', { name: 'Keep monthly' }));
    expect(membership.chooseNextPlan).toHaveBeenCalledWith(TEST_SPACE.id, null);
  });

  it('says plainly that leaving early isn\'t refunded', async () => {
    open(ACTIVE, {});
    expect(await screen.findByText(/Leaving early isn't refunded/)).toBeTruthy();
  });
});

describe('PLANS-01: leaving a longer plan (Muheez, option B)', () => {
  it('has no early-exit charge: access to the end, nothing refunded', async () => {
    const user = userEvent.setup();
    const quote = { in_trial: false, access_until: inDays(200), days_remaining: 200, fee_kobo: 0, amount_kobo: 0, voice_notes: 0, plan_months: 12 };
    vi.mocked(membership.fetchExitQuote).mockResolvedValue(quote);
    vi.mocked(membership.cancelMembership).mockResolvedValue(quote);
    open(ACTIVE, { mine: PLANS[3]! });
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    expect(await screen.findByRole('heading', { name: 'No early-exit charge' })).toBeTruthy();
    expect(screen.getByText(/You're on a 12-month plan, so there's no early-exit charge/).textContent).toContain("What you've already paid isn't refunded.");
    expect(screen.queryByText(/for each day/)).toBeNull();
    await user.click(screen.getAllByRole('button', { name: 'Cancel membership' }).at(-1)!);
    expect(membership.cancelMembership).toHaveBeenCalledWith(TEST_SPACE.id, 0);
    expect((await screen.findByRole('status')).textContent).not.toContain('early-exit charge of');
  });
});

describe('PLANS-01: switched off', () => {
  it('shows no plans at all', async () => {
    open(TRIAL, { on: false, first_payment: true });
    expect(await screen.findByRole('button', { name: 'Pay ₦5,000' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Choose your plan' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Your plan' })).toBeNull();
    expect(screen.queryByText(/Leaving early isn't refunded/)).toBeNull();
  });
});

describe('PLANS-01: prices', () => {
  it('works out the price a month and the saving against monthly', async () => {
    const real = await vi.importActual<typeof import('../../lib/membership')>('../../lib/membership');
    expect(real.perMonthKobo({ months: 12, amount_kobo: 5000000 })).toBe(416700);
    expect(real.perMonthKobo({ months: 6, amount_kobo: 2600000 })).toBe(433300);
    expect(real.planSaving({ months: 3, amount_kobo: 1350000 }, 500000)).toBe('Save 10%');
    expect(real.planSaving({ months: 6, amount_kobo: 2600000 }, 500000)).toBe('Save 13%');
    expect(real.planSaving({ months: 12, amount_kobo: 5000000 }, 500000)).toBe('Save 17%');
    expect(real.planSaving({ months: 3, amount_kobo: 1500000 }, 500000)).toBeNull();
    expect(real.planName(1)).toBe('Monthly');
  });
});
