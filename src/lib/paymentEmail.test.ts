import { describe, expect, it } from 'vitest';
import { money, paymentWords, type PaymentFacts } from '../../workers/notify/src/paymentEmailWords';
import { naira } from './membership';
import { cardName, dayWords, lastPaidAt } from './membershipWords';

// PAYMENT-EMAIL: the email after a payment says what Membership says. Its dates come from the database (private.payment_email_facts);
// its words are the Worker's own copy (workers/notify/src/paymentEmailWords.ts), held to the page's here.
const CARD: PaymentFacts = {
  id: 'e1', email: 'maryam@example.test', name: 'Maryam', amount_kobo: 500000, currency: 'NGN', months: 1, paid_on: '2027-01-01', channel: 'card', by_hand: false,
  card: { brand: 'visa', last4: '4242' }, from: '2027-01-01', to: '2027-01-31', paid_up_to: '2027-01-31', free_days_waiting: null,
  next: { on: '2027-02-01', at: null, amount_kobo: 500000, currency: 'NGN', months: 1, new_plan: false, days: 5, card: { brand: 'visa', last4: '4242' } },
};

describe('the payment email, beside Membership', () => {
  it('says money and cards the same way', () => {
    for (const kobo of [500000, 1350000, 5000000, 5050, 123456789]) expect(money(kobo)).toBe(naira(kobo));
    expect(paymentWords(CARD).rows[1]![1]).toBe(cardName({ card_brand: 'visa', last4: '4242' }));
    expect(paymentWords(CARD).box.day).toBe(dayWords('2027-02-01T12:00:00Z').replace(',', ''));
  });
  // The same list as "last paid day" in supabase/tests/database/payment_email.test.sql.
  it.each([
    ['2026-12-31T23:00:00Z', '23:00', '31 December 2026'], ['2027-02-10T22:00:00Z', '23:00', '10 February 2027'], ['2027-02-10T21:59:00Z', '23:00', '9 February 2027'],
    ['2027-02-03T13:00:00Z', '23:00', '2 February 2027'], ['2027-01-31T23:00:00Z', '01:00', '30 January 2027'], ['2027-02-01T00:00:00Z', '01:00', '31 January 2027'],
  ])('time that ends %s, locking at %s, is paid up to %s', (end, lock, day) => {
    expect(new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Africa/Lagos' }).format(lastPaidAt(end, lock, 'Africa/Lagos'))).toBe(day);
  });
});
