import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as membership from '../../lib/membership';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/membership', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/membership')>();
  return { ...real, isPaymentsConfigured: true, startCheckout: vi.fn(), openPopup: vi.fn(), fetchMembership: vi.fn(), verifyPayment: vi.fn().mockResolvedValue('applied'),
    fetchExitQuote: vi.fn(), cancelMembership: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const PLAN = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const ACTIVE: membership.Membership = {
  subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: inDays(30), next_charge_at: inDays(30) },
  plan: PLAN,
  card: { card_brand: 'visa', last4: '4081', channel: 'card' },
  payments: [{ id: 'p1', amount_kobo: 500000, currency: 'NGN', paid_at: new Date().toISOString(), channel: 'card', kind: 'membership', reference: 'wmt_ref_1' }],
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
    expect(await screen.findByText('MEMBERSHIP · NOT STARTED YET')).toBeTruthy();
    // FEE-WORDS: before the 10 days, the big words are the days; the fee is in the line and on Pay.
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.getByText(/administrative fee of ₦5,000 a month/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pay ₦5,000' }));
    expect(membership.startCheckout).toHaveBeenCalledWith(TEST_SPACE.id);
    expect(membership.openPopup).toHaveBeenCalledWith('ACCESS_test');
    expect(await screen.findByText('Payment not finished. Pay whenever you’re ready. If you’ve already sent the money, don’t pay again: this page shows it when it arrives.')).toBeTruthy();
    expect(membership.verifyPayment).not.toHaveBeenCalled(); // closed early: nothing to verify
    expect(screen.getByText('No payments yet. Each one you make shows here, with what it paid for.')).toBeTruthy();
  });

  const NONE: membership.Membership = { subscription: null, plan: PLAN, card: null, payments: [] };
  const WAITING: membership.Membership = { ...NONE, waiting: { reference: 'wmt_open', created_at: new Date(Date.now() - 60_000).toISOString() } };

  it('PAY-WRONG: a payment that has not arrived is remembered, and Paystack is asked as the page opens', async () => {
    vi.mocked(membership.verifyPayment).mockResolvedValue('pending');
    vi.mocked(membership.fetchMembership).mockResolvedValue(WAITING);
    open(WAITING);
    expect(await screen.findByText(/^You started a payment (today|yesterday) at .* don’t pay again/)).toBeTruthy();
    // The line shows first and Paystack is asked just after, in the effect (Reviewer, #830 26 Dec: main went red once here).
    await waitFor(() => expect(membership.verifyPayment).toHaveBeenCalledWith('wmt_open'));
    // They may not have sent it, so Pay stays, but the line is read first and Pay is the lighter button.
    const pay = screen.getByRole('button', { name: 'Pay ₦5,000' });
    const line = screen.getByText(/^You started a payment/);
    expect(line.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([line.getAttribute('role'), /secondary/.test(pay.className)]).toEqual(['status', true]);
  });

  it('PAY-WRONG: with nothing on its way, Pay is the main button', async () => {
    open(NONE);
    expect((await screen.findByRole('button', { name: 'Pay ₦5,000' })).className).toMatch(/primary/);
  });

  it('PAY-WRONG: a payment made twice says so on its receipt, and only there', async () => {
    const one = ACTIVE.payments[0]!;
    open({ ...ACTIVE, payments: [{ ...one, id: 'second' }, one], twice: ['second'] });
    const said = await screen.findAllByText('Paid twice. An admin will refund this one.');
    expect(said).toHaveLength(1);
    expect(said[0]!.closest('summary')).toBeTruthy();
  });

  it('REFUND-TOLD: a refunded payment stays on the list and says so', async () => {
    const one = ACTIVE.payments[0]!;
    open({ ...ACTIVE, payments: [{ ...one, id: 'back', status: 'reversed' }, { ...one, status: 'success' }] });
    const said = await screen.findAllByText('Refunded');
    expect(said).toHaveLength(1);
    expect(said[0]!.closest('summary')).toBeTruthy();
  });

  it('PAY-WRONG: a transfer that has landed shows as soon as the page is opened', async () => {
    const view = open(WAITING);
    vi.mocked(membership.verifyPayment).mockImplementation(async () => {
      view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), ACTIVE);
      return 'applied';
    });
    expect(await screen.findByText('MEMBERSHIP · ACTIVE')).toBeTruthy();
    expect(screen.queryByText(/don’t pay again/)).toBeNull();
  });

  it('PAY-WRONG: a window that fails because the payment is already made says it is received', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockResolvedValue({ access_code: 'ACCESS_test', reference: 'wmt_abc' });
    vi.mocked(membership.openPopup).mockRejectedValue(new Error('popup_error'));
    vi.mocked(membership.verifyPayment).mockResolvedValue('already');
    vi.mocked(membership.fetchMembership).mockResolvedValue(ACTIVE);
    open(NONE);
    await user.click(await screen.findByRole('button', { name: 'Pay ₦5,000' }));
    expect(await screen.findByText(/^Payment received\. You're paid up to/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('PAY-WRONG: a card that has expired is said on the Card section', async () => {
    open({ ...ACTIVE, card: { ...ACTIVE.card!, exp_month: 1, exp_year: 2025 } });
    expect(await screen.findByText('Visa ending 4081. It expired in January 2025, so a payment on it may not go through. Change it below.')).toBeTruthy();
  });

  it('after Paystack says paid, it waits for the verified webhook, then shows the new date', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.startCheckout).mockResolvedValue({ access_code: 'ACCESS_test', reference: 'wmt_abc' });
    vi.mocked(membership.openPopup).mockResolvedValue('paid');
    vi.mocked(membership.fetchMembership).mockResolvedValue(ACTIVE);
    open({ subscription: null, plan: PLAN, card: null, payments: [] });
    await user.click(await screen.findByRole('button', { name: 'Pay ₦5,000' }));
    expect(await screen.findByText(/^Payment received\. You're paid up to/)).toBeTruthy();
    expect(membership.verifyPayment).toHaveBeenCalledWith('wmt_abc'); // PAY-08: verified on return
    expect(screen.getByText('MEMBERSHIP · ACTIVE')).toBeTruthy();
    expect(screen.getByText(/^Visa ending 4081\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull();
  });

  it('MT-05: here before the Space had a price: free until the date, pay or leave, and no card asked for', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.fetchExitQuote).mockResolvedValue({ in_trial: true, access_until: inDays(20), days_remaining: 0, fee_kobo: 300000, amount_kobo: 0, voice_notes: 0 });
    open({ subscription: { id: 's1', status: 'trialing', under_notice: true, trial_ends_at: inDays(20), current_period_end: null, next_charge_at: null }, plan: { ...PLAN, amount_kobo: 300000 }, card: null, payments: [] });
    expect(await screen.findByText('MEMBERSHIP · FREE FOR NOW')).toBeTruthy();
    expect(screen.getByText(/never charged unless you choose to pay/)).toBeTruthy();
    expect(screen.queryByText(/trial/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Pay ₦3,000' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a card' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel membership' }));
    expect((await screen.findByText('Nothing to pay')).nextSibling?.textContent).toBe("It's still free for you");
    expect(screen.queryByText(/trial/i)).toBeNull();
  });

  it('M-53, M-54: a late payment asks for more time in its own card, and Add a card says what it costs', async () => {
    open({ subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-2), next_charge_at: null, grace_ends_at: inDays(3) }, plan: PLAN, card: null, payments: [] });
    expect(await screen.findByText(/Pay ₦5,000 by .* to keep ticking\. Your history stays safe either way\./)).toBeTruthy();
    expect(await screen.findByText('Need a few more days? Ask, and the owner will decide.')).toBeTruthy();
    expect(screen.getByText(/^Add a card: we charge ₦50 once to check it\./)).toBeTruthy();
  });

  it('NO-FEE: a member the owner made free reads why, with no Pay, card, longer plan or "Ask for more time"', async () => {
    open({ subscription: null, plan: PLAN, card: null, payments: [], noFee: true });
    expect(await screen.findByText('NO FEE FOR YOU')).toBeTruthy();
    expect(screen.getByText('The owner has made your membership free. You do everything every member does.')).toBeTruthy();
    expect(screen.queryByText('Owners and admins of a group have no membership fee.')).toBeNull();
    expect(screen.queryByRole('button', { name: /Pay|Add a card|Ask/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Card' })).toBeNull();
    // Never paid: no empty Payments section.
    expect(screen.queryByRole('heading', { name: 'Payments' })).toBeNull();
  });

  it('NO-FEE: when whether she pays can\'t be read, Membership says it couldn\'t load, never a price and Pay', async () => {
    vi.mocked(membership.fetchMembership).mockRejectedValue(new Error('Failed to fetch'));
    renderApp('/you/membership');
    expect(await screen.findByText(/We couldn.t load your membership/, undefined, { timeout: 8_000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
  });

  it('NO-FEE: made free after paying, her receipts are still listed', async () => {
    open({ ...ACTIVE, subscription: null, card: null, noFee: true });
    expect(await screen.findByText('NO FEE FOR YOU')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Payments' })).toBeTruthy();
    expect(screen.getByText('Receipt')).toBeTruthy();
  });

  it('paid up for more than a week: no Pay button', async () => {
    open(ACTIVE);
    expect(await screen.findByText('MEMBERSHIP · ACTIVE')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull();
    // N-99: each payment opens to its receipt.
    await userEvent.setup().click(screen.getByText('Receipt'));
    expect(screen.getByText('wmt_ref_1')).toBeTruthy();
    // M-53: what the ₦50 is, and what happens to it.
    expect(screen.getByText(/^To save a new card we charge ₦50 once to check it\. It isn't refunded or taken off your next payment\.$/)).toBeTruthy();
    expect(screen.queryByText(/Donations for missed days are separate/)).toBeNull();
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

describe('Membership: next payment and cancel (PAY-06, NO-EXIT-CHARGE)', () => {
  const QUOTE: membership.ExitQuote = {
    in_trial: false, access_until: inDays(9), days_remaining: 9, fee_kobo: 0, amount_kobo: 0, voice_notes: 0,
  };

  it('shows the next payment: amount, date and card', async () => {
    open(ACTIVE);
    expect(await screen.findByRole('heading', { name: 'Next payment' })).toBeTruthy();
    expect(screen.getByText(/^₦5,000 on .*, from your Visa ending 4081\.$/)).toBeTruthy();
  });

  it('says leaving is free and when access ends before cancelling; "Keep my membership" changes nothing', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.fetchExitQuote).mockResolvedValue({ ...QUOTE, access_until: ACTIVE.subscription!.current_period_end! });
    open(ACTIVE);
    expect(await screen.findByText('There’s no charge for leaving. Nothing changes until you confirm.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel membership' }));
    const sheet = await screen.findByRole('group', { name: 'Cancel your membership?' });
    // M-51: what happens, a row each (the approved board, without the charge that's gone), and two things to try first.
    const rows = (name: string) => within(within(sheet).getByRole('list', { name })).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows('If you cancel')).toEqual([
      expect.stringMatching(/^You keep your accessUntil \d+ \w+ 20\d\d$/), "No more paymentsYour card isn't charged again", "No refundWhat you've already paid isn't refunded"]);
    // The same day as at the top (the database gives both the end of the paid period): not the 20th there and the 21st here.
    const day = /Paid up to (\d+ \w+ \d+)\./.exec(document.body.textContent ?? '')?.[1];
    expect(rows('If you cancel')[0]).toBe(`You keep your accessUntil ${day}`);
    expect(rows('Before you go')).toEqual(['Request a pause1 to 30 days off, once an admin approves it', 'Comeback modeUp to three actions, for three days']);
    expect(within(sheet).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/you/grace/pause', '/you/grace/comeback']);
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual(['Keep my membership', 'Cancel membership']);
    expect(document.body.textContent).not.toMatch(/early-exit|voice note|\bowe\b/i);
    await user.click(screen.getByRole('button', { name: 'Keep my membership' }));
    expect(screen.queryByRole('group', { name: 'Cancel your membership?' })).toBeNull();
    expect(membership.cancelMembership).not.toHaveBeenCalled();
  });

  it('confirming cancels with nothing owed; access runs to the period end', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.fetchExitQuote).mockResolvedValue(QUOTE);
    vi.mocked(membership.cancelMembership).mockResolvedValue(QUOTE);
    vi.mocked(membership.fetchMembership).mockResolvedValue({ ...ACTIVE, subscription: { ...ACTIVE.subscription!, status: 'cancelled', next_charge_at: null } });
    open(ACTIVE);
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    expect(membership.cancelMembership).toHaveBeenCalledWith(TEST_SPACE.id, 0);
    expect(await screen.findByText(/^Cancelled\. Your access runs to/)).toBeTruthy();
    expect(screen.queryByText(/early-exit|An admin will contact you/)).toBeNull();
    expect(await screen.findByText('MEMBERSHIP · CANCELLED')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
    // The card isn't charged again, and can't be changed (Muheez's live test, 12 Dec).
    expect(await screen.findByText("Visa ending 4081. It won't be charged again.")).toBeTruthy();
    expect(screen.queryByText(/renews on it each month/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change card' })).toBeNull();
  });

  it('in the trial there is no charge', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.fetchExitQuote).mockResolvedValue({ ...QUOTE, in_trial: true, days_remaining: 0, amount_kobo: 0, voice_notes: 0 });
    open({ subscription: { id: 's2', status: 'trialing', trial_ends_at: inDays(4), current_period_end: null, next_charge_at: null }, plan: PLAN, card: null, payments: [] });
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    const sheet = await screen.findByRole('group', { name: 'Cancel your membership?' });
    expect(within(sheet).getByText('Nothing to pay').nextSibling?.textContent).toBe("You're in your 10 days");
    expect(within(sheet).queryByText('No refund')).toBeNull();
    // No card saved, so nothing is said about one.
    expect(sheet.textContent).not.toMatch(/card/);
    expect(screen.getByRole('button', { name: 'Cancel membership' })).toBeTruthy();
  });

  it('a database that would still charge refuses, and nothing is cancelled', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.fetchExitQuote).mockResolvedValue({ ...QUOTE, fee_kobo: 500000, amount_kobo: 4500000, voice_notes: 9 });
    vi.mocked(membership.cancelMembership).mockRejectedValue(Object.assign(new Error('quote_changed'), { reason: 'quote_changed' }));
    open(ACTIVE);
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    expect(membership.cancelMembership).toHaveBeenCalledWith(TEST_SPACE.id, 0);
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing has changed');
  });
});

describe('F18-11: cancelling while a payment is in progress', () => {
  it('asks her to finish or close her payment first, and cancels nothing', async () => {
    const user = userEvent.setup();
    vi.mocked(membership.fetchExitQuote).mockResolvedValue({ in_trial: false, access_until: '2027-01-24T22:00:00Z', days_remaining: 9,
      fee_kobo: 0, amount_kobo: 0, voice_notes: 0 } as membership.ExitQuote);
    vi.mocked(membership.cancelMembership).mockRejectedValue(Object.assign(new Error('payment_in_progress'), { reason: 'payment_in_progress' }));
    open(ACTIVE);
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel membership' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Finish or close your payment first');
  });
});

describe('Owners and admins (Dec-46)', () => {
  it('never pay: exempt, with no Pay, next payment or Cancel', async () => {
    const view = renderApp('/you/membership', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), ACTIVE);
    expect(await screen.findByText('NO FEE FOR YOU')).toBeTruthy();
    expect(screen.queryByText(/don't pay a membership fee/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Next payment' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel membership' })).toBeNull();
  });
});
