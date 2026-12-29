import { describe, expect, it } from 'vitest';
import type { Membership, Subscription } from './membership';
import { accessTo, cardExpiry, dueOn, firstPaymentTerms, lastPaidAt, lastPaidDay, longDate, membershipStatus, paidFor, paidHow, paidUpTo, waitingLine } from './membershipWords';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const MONTHLY = { months: 1, amount_kobo: 500000 };
const none: Membership = { subscription: null, plan: { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 }, card: null, payments: [] };
const has = (over: Partial<Subscription>): Membership => ({ ...none, subscription: { id: 's', status: 'active', trial_ends_at: null, current_period_end: null, next_charge_at: null, ...over } });
const said = (m: Membership, price: { months: number; amount_kobo: number } = MONTHLY) => { const { word, line } = membershipStatus(m, price, NOW); return `${word} | ${line}`; };
const big = (m: Membership) => { const b = membershipStatus(m, MONTHLY, NOW).big; return b ? `${b.value}${b.unit}` : null; };

describe('M-47, M-54, N-99, N-100: the status and what happens next', () => {
  it('before the trial starts, after a membership has ended, and with no trial', () => {
    expect(said(none)).toBe('NOT STARTED YET | Your first 10 days are to see if the WMT community is where you want to be. They start at your first check-in. After that, there’s an administrative fee of ₦5,000 a month to keep the platform and community running.');
    // FEE-WORDS: before the 10 days, the big words are the days, not the money.
    expect(big(none)).toBe('10 days');
    expect(said({ ...none, ended: true })).toBe('NOT ACTIVE | To come back, pay the ₦5,000 administrative fee. It starts a new month from today.');
    expect(big({ ...none, ended: true })).toBeNull();
    expect(said({ ...none, plan: { ...none.plan!, trial_days: 0 } })).toBe('NOT STARTED YET | Your membership starts the day you pay.');
  });
  it('in the trial: the days left, the date the first payment is due, and what follows', () => {
    expect(said(has({ status: 'trialing', trial_ends_at: '2027-01-01T10:00:00Z' })))
      .toBe('YOUR 10 DAYS | Your 10 days end on 1 January 2027. If WMT is working for you, stay with us: the administrative fee is ₦5,000 a month, from that day.');
    expect(big(has({ status: 'trialing', trial_ends_at: '2027-01-01T10:00:00Z' }))).toBe('10 days left');
    expect(big(has({ status: 'trialing', trial_ends_at: '2026-12-22T22:00:00Z' }))).toBe('Last day');
    // FIRST-DAY: joined before the first day, the 10 days haven't started: the day they start, never "13 days left".
    const later = has({ status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01' });
    expect(said(later)).toBe('NOT STARTED YET | Your 10 days start on Friday 1 January. After that, there’s an administrative fee of ₦5,000 a month to keep the platform and community running.');
    expect(big(later)).toBe('10 days');
    // From the day a payment is due, the big ₦5,000 stays.
    expect(big(has({ status: 'past_due', trial_ends_at: '2026-12-20T22:00:00Z', grace_ends_at: '2026-12-25T22:00:00Z' }))).toBeNull();
    expect(said(has({ status: 'trialing', trial_ends_at: '2026-12-22T22:00:00Z' }), { months: 3, amount_kobo: 1350000 }))
      .toContain('YOUR 10 DAYS | Your 10 days end on 22 December 2026. If WMT is working for you, stay with us: the administrative fee is ₦13,500 every 3 months, from that day.');
    expect(said(has({ status: 'trialing', under_notice: true, trial_ends_at: '2027-01-15T10:00:00Z' }), { months: 1, amount_kobo: 300000 }))
      .toBe('FREE FOR NOW | Free for you until 15 January 2027. After that it is ₦3,000 a month to stay. You are never charged unless you choose to pay.');
  });
  it('NEWCOMERS: a practice tick before 1 January: when the 10 days start, not "19 days left"; from that day, as before', () => {
    const waits = has({ status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01' });
    expect(said(waits)).toBe('NOT STARTED YET | Your 10 days start on Friday 1 January. After that, there’s an administrative fee of ₦5,000 a month to keep the platform and community running.');
    // FEE-WORDS on top: from that day, "Your 10 days" with the days left as the big words.
    expect(membershipStatus(waits, MONTHLY, Date.parse('2027-01-02T10:00:00Z')).word).toBe('YOUR 10 DAYS');
    expect(membershipStatus(waits, MONTHLY, Date.parse('2027-01-02T10:00:00Z')).big).toEqual({ value: '9', unit: ' days left' });
  });
  it('REFUND-TOLD: when it was refunded in full, says so rather than that it is due', () => {
    expect(said(has({ status: 'past_due', current_period_end: '2026-12-22T10:00:00Z', grace_ends_at: '2026-12-27T10:00:00Z', refunded_kobo: 5000000 })))
      .toBe('PAYMENT DUE | Your ₦50,000 was refunded. To keep ticking, pay by 11am on Sunday 27 December.');
    expect(said(has({ status: 'blocked', current_period_end: '2026-12-10T10:00:00Z', refunded_kobo: 500000 })))
      .toBe('OVERDUE | Your ₦5,000 was refunded. Ticking is paused until the ₦5,000 fee is paid. Your history and your family stay as they are.');
  });
  it('when a payment is late: what was due, by when, and what stops', () => {
    expect(said(has({ status: 'past_due', current_period_end: '2026-12-21T10:00:00Z', grace_ends_at: '2026-12-26T10:00:00Z' })))
      .toBe('PAYMENT DUE | Your next month of WMT started on 21 December 2026. Pay ₦5,000 by 11am on Saturday 26 December to keep ticking. Your history stays safe either way.');
    expect(said(has({ status: 'past_due', trial_ends_at: '2026-12-20T10:00:00Z', grace_ends_at: '2026-12-25T10:00:00Z' })))
      .toContain('Your 10 days ended on 20 December 2026. If WMT is working for you, stay with us. Pay the ₦5,000 administrative fee by 11am on Friday 25 December');
    expect(said(has({ status: 'blocked', current_period_end: '2026-12-10T10:00:00Z' })))
      .toBe('OVERDUE | Your next month of WMT started on 10 December 2026. Ticking is paused until the ₦5,000 fee is paid. Your history and your family stay as they are.');
  });
  it('PAY-WRONG: a refused card is named, with whether it has expired or when it is tried again', () => {
    const card = { card_brand: 'visa', last4: '4081', channel: 'card', exp_month: 11, exp_year: 2026 };
    const late = has({ status: 'past_due', current_period_end: '2026-12-21T10:00:00Z', grace_ends_at: '2026-12-26T10:00:00Z', next_charge_at: '2026-12-24T10:00:00Z' });
    expect(said({ ...late, card, refused: true }))
      .toBe('PAYMENT DUE | Your Visa ending 4081 has expired, so this month’s ₦5,000 didn’t go through. Pay by 11am on Saturday 26 December to keep ticking. Your history stays safe either way.');
    expect(said({ ...late, card: { ...card, exp_month: 12 }, refused: true }))
      .toBe('PAYMENT DUE | This month’s ₦5,000 didn’t go through on your Visa ending 4081. Pay by 11am on Saturday 26 December to keep ticking. We’ll try the card again on 24 December 2026. Your history stays safe either way.');
    // A new card since: it wasn't the one refused.
    expect(said({ ...late, card, refused: false })).toContain('Your next month of WMT started on 21 December 2026.');
    expect([cardExpiry(card, NOW), cardExpiry(card, Date.parse('2026-11-30T20:00:00Z')), cardExpiry({ ...card, exp_month: null }, NOW)]).toEqual(['November 2026', null, null]);
  });
  it('paid up: the last paid day, the day before the next payment; more time says until when', () => {
    expect(said(has({ current_period_end: '2027-01-21T10:00:00Z', next_charge_at: '2027-01-21T10:00:00Z' }))).toBe('ACTIVE | Paid up to 20 January 2027.');
    expect(said(has({ current_period_end: '2026-12-20T10:00:00Z', next_charge_at: '2026-12-28T10:00:00Z' })))
      .toBe('ACTIVE | Your ₦5,000 was due on 20 December 2026. You have until 28 December 2026 to pay.');
    expect(paidUpTo('2027-03-01T10:00:00Z')).toBe('28 February 2027');
  });
});

it('PAY-WRONG: a payment that has not arrived says when it was started, in their own time, and not to pay twice', () => {
  const tail = 'and it hasn’t arrived. If you’ve already sent the money, don’t pay again: this page shows it when it arrives. If you didn’t send it, you can pay now.';
  expect(waitingLine('2026-12-22T08:05:00Z', 'Africa/Lagos', NOW)).toBe(`You started a payment today at 9:05am, ${tail}`);
  expect(waitingLine('2026-12-21T22:30:00Z', 'Africa/Lagos', NOW)).toBe(`You started a payment yesterday at 11:30pm, ${tail}`);
  expect(waitingLine('2026-12-21T23:30:00Z', 'Africa/Lagos', NOW)).toContain('today at 12:30am');
});

describe('M-52: the terms of a first payment', () => {
  it('says the amount, the dates it covers and that it isn’t refunded; and in the trial, that there’s no rush', () => {
    const trial = has({ status: 'trialing', trial_ends_at: '2026-12-25T10:00:00Z' }).subscription;
    expect(firstPaymentTerms({ months: 3, amount_kobo: 1350000 }, trial, new Date(NOW))).toEqual([
      'You don’t have to pay yet: your free days run to 25 December 2026. If you pay now, you keep them, and your month starts when they end.',
      'Pay ₦13,500 today and your 3 months start on 25 December 2026 and run to 24 March 2027. This payment can’t be refunded if you leave early.',
    ]);
    // Before the first check-in (Claude 6, 23 Dec).
    expect(firstPaymentTerms(MONTHLY, null, new Date(NOW), '2027-01-01T10:00:00Z')).toEqual([
      'You don’t have to pay yet: your free days start at your first check-in. If you pay now, you keep them.',
      'Pay ₦5,000 today and your month starts on 1 January 2027 and runs to 31 January 2027. If your first check-in is after today, both dates move on. This payment can’t be refunded if you leave early.']);
    expect(firstPaymentTerms(MONTHLY, null, new Date(NOW))).toEqual([
      'Pay ₦5,000 today and your month starts today and runs to 21 January 2027. This payment can’t be refunded if you leave early.']);
  });
  it('adds months as the database does: 31 January and a month is the end of February', () => {
    expect(longDate(lastPaidDay(new Date(2027, 0, 31), 1))).toBe('27 February 2027');
    expect(longDate(lastPaidDay(new Date(2026, 11, 22), 12))).toBe('21 December 2027');
  });
});

it('N-99: a receipt says what it was for and how it was paid', () => {
  const row = { id: 'p', currency: 'NGN', paid_at: null, channel: 'bank_transfer', amount_kobo: 500000 };
  expect([paidFor({ ...row, kind: 'membership' }), paidFor({ ...row, kind: 'early_exit' }), paidFor({ ...row, kind: 'other', amount_kobo: 5000 }), paidFor({ ...row, kind: 'other' })])
    .toEqual(['Membership', 'Early-exit charge', 'Card check', 'Other payment']);
  expect([paidHow(row), paidHow({ ...row, channel: null })]).toEqual(['Bank transfer', null]);
});

describe('M-51: the day access ends is the same day everywhere', () => {
  const noon = Date.parse('2027-01-02T12:00:00Z');
  const sub = (over: object) => ({ subscription: { id: 's', status: 'active', trial_ends_at: null, current_period_end: '2027-01-21T12:00:00Z', next_charge_at: null, ...over }, plan: null, card: null, payments: [] }) as unknown as Parameters<typeof membershipStatus>[0];
  it('a paid period: the last paid day, before and after cancelling', () => {
    expect(membershipStatus(sub({}), null, noon).line).toBe('Paid up to 20 January 2027.');
    expect(accessTo('2027-01-21T12:00:00Z', true, noon)).toBe('20 January 2027');
    expect(membershipStatus(sub({ status: 'cancelled' }), null, noon).line).toBe('Your access runs to 20 January 2027. No more payments.');
  });
  it('a free trial: the day it ends', () => {
    expect(accessTo('2027-01-21T12:00:00Z', false, noon)).toBe('21 January 2027');
    expect(membershipStatus(sub({ status: 'cancelled', current_period_end: null, trial_ends_at: '2027-01-21T12:00:00Z' }), null, noon).line).toBe('Your access runs to 21 January 2027. No more payments.');
  });
  it('never a day that has passed, when the period ends today or was given more time', () => {
    expect(accessTo('2027-01-02T15:00:00Z', true, noon)).toBe('2 January 2027');
    expect(accessTo('2027-01-02T12:00:00Z', true, noon)).toBe('2 January 2027');
  });
});

// PAID-UP-TO (FEES-JANUARY, Reviewer #830 28 Dec 01:33 and 01:43): the last paid day is the last day whose lock (11pm unless the
// group says otherwise) the paid time reaches. The notice says the same with private.last_paid_day: its test,
// supabase/tests/database/late_payment_paid_up_to.test.sql, has these cases too; change both together.
// Times are built in the machine's own zone, as longDate writes them, so these hold anywhere.
describe('PAID-UP-TO: the last day the paid time covers', () => {
  const at = (m: number, d: number, h: number, min = 0) => new Date(2027, m - 1, d, h, min).toISOString();
  it('a month ending at midnight covers the day before', () => {
    expect(paidUpTo(at(2, 1, 0))).toBe('31 January 2027');
  });
  it('a month ending at the 11pm lock, as after free days, covers that day itself', () => {
    expect(paidUpTo(at(2, 10, 23))).toBe('10 February 2027');
    expect(accessTo(at(2, 10, 23), true, Date.parse(at(1, 20, 12)))).toBe('10 February 2027');
  });
  it('a month ending mid-afternoon covers the day before, as it did', () => {
    expect(paidUpTo(at(2, 3, 14))).toBe('2 February 2027');
  });
  it('a group with another lock time goes by its own', () => {
    expect(paidUpTo(at(2, 10, 22, 30), '22:30')).toBe('10 February 2027');
    expect(paidUpTo(at(2, 10, 22, 30))).toBe('9 February 2027');
    expect(paidUpTo(at(2, 10, 22, 29), '22:30')).toBe('9 February 2027');
  });
  it('a group that closes after midnight: 12:30am on the 11th is the 10th\u2019s close', () => {
    expect(paidUpTo(at(2, 11, 0, 30), '00:30:00')).toBe('10 February 2027');
    expect(paidUpTo(at(2, 11, 0, 0), '00:30:00')).toBe('9 February 2027');
    expect(paidUpTo(at(2, 10, 23, 30), '00:30')).toBe('9 February 2027');
  });
  it('in the member\u2019s own time zone: 10pm UTC is the lock in Lagos and before it in London', () => {
    expect(longDate(lastPaidAt('2027-02-10T22:00:00Z', '23:00', 'Africa/Lagos'))).toBe(longDate(Date.parse(at(2, 10, 12))));
    expect(new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })
      .format(lastPaidAt('2027-02-10T22:00:00Z', '23:00', 'Europe/London'))).toBe('9 February');
    expect(new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })
      .format(lastPaidAt('2027-02-10T23:00:00Z', '23:00', 'Europe/London'))).toBe('10 February');
  });
  it('the due day says the hour only where the month ends at the group\u2019s lock (Reviewer, 02:05)', () => {
    expect(dueOn(at(2, 10, 23))).toBe('at 11pm on 10 February 2027');
    expect(dueOn(at(2, 10, 22), '22:00:00')).toBe('at 10pm on 10 February 2027');
    expect(dueOn(at(2, 10, 22, 30), '22:30')).toBe('at 10:30pm on 10 February 2027');
    expect(dueOn(at(2, 1, 0))).toBe('on 1 February 2027');
    expect(dueOn(at(2, 3, 14))).toBe('on 3 February 2027');
    expect(dueOn(at(2, 10, 23), '22:00')).toBe('on 10 February 2027');
  });
  it('a group that closes at 10pm: Paid up to counts its own close; the 10 days keep #908\u2019s words', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const trial = has({ status: 'trialing', trial_ends_at: at(1, 10, 22) });
    expect(membershipStatus(trial, MONTHLY, Date.parse(at(1, 8, 12)), zone, '22:00:00').line).toMatch(/^Your 10 days end on 10 January 2027\./);
    expect(membershipStatus(has({ status: 'active', current_period_end: at(2, 10, 22) }), MONTHLY, Date.parse(at(1, 20, 12)), zone, '22:00:00').line).toBe('Paid up to 10 February 2027.');
    expect(membershipStatus(has({ status: 'active', current_period_end: at(2, 10, 22) }), MONTHLY, Date.parse(at(1, 20, 12)), zone).line).toBe('Paid up to 9 February 2027.');
  });
  it('after free days that end at the lock, the paid month starts the next day and runs to that day a month on', () => {
    const trial = has({ status: 'trialing', trial_ends_at: at(1, 10, 23) }).subscription;
    expect(firstPaymentTerms(MONTHLY, trial, new Date(at(1, 9, 12)))[1]).toBe(
      'Pay \u20a65,000 today and your month starts on 11 January 2027 and runs to 10 February 2027. This payment can\u2019t be refunded if you leave early.');
  });
});
