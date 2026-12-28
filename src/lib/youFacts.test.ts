import { describe, expect, it } from 'vitest';
import type { Subscription } from './membership';
import { buddyToday, lastSevenDays, lastSevenLine, leaveFact, medalsFact, membershipFact } from './youFacts';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const sub = (over: Partial<Subscription>): Subscription => ({ id: 's', status: 'active', trial_ends_at: null, current_period_end: null, next_charge_at: null, ...over });
const fact = (over: Partial<Subscription> | null | undefined, exempt = false) => membershipFact(over ? sub(over) : over, exempt, 'Africa/Lagos', NOW);

describe('the facts on You (YOU-LOOK)', () => {
  it('membership: where it stands, on the member’s own calendar', () => {
    // The last paid day, as Membership says it ("Paid up to 13 January"): the next payment is on the 14th, 00:30 in Lagos.
    expect(fact({ current_period_end: '2027-01-13T23:30:00Z' }).fact).toBe('Paid to 13 Jan');
    // PAID-UP-TO: a month that ends at the 11pm lock (after free days) covers that day itself, as Membership says.
    expect(fact({ current_period_end: '2027-02-10T22:00:00Z' }).fact).toBe('Paid to 10 Feb');
    // A group that closes at 10pm: its own close (Reviewer, 02:05).
    expect(membershipFact(sub({ current_period_end: '2027-02-10T21:00:00Z' }), false, 'Africa/Lagos', NOW, null, false, '22:00:00').fact).toBe('Paid to 10 Feb');
    expect(membershipFact(sub({ current_period_end: '2027-02-10T21:00:00Z' }), false, 'Africa/Lagos', NOW).fact).toBe('Paid to 9 Feb');
    expect(fact({ current_period_end: '2026-12-22T15:00:00Z' }).fact).toBe('Paid to 22 Dec'); // ends later today: never a day that has passed
    expect(fact({ current_period_end: '2026-12-20T09:00:00Z', next_charge_at: '2026-12-28T09:00:00Z' })).toMatchObject({ fact: 'Payment due 28 Dec', due: true });
    expect(fact({ status: 'trialing', trial_ends_at: '2026-12-31T21:59:00Z' }).fact).toBe('Your free days, to 31 Dec');
    // FEE-WORDS: the group's number of days; FIRST-DAY: not started yet, the day they start.
    expect(membershipFact({ id: 's', status: 'trialing', trial_ends_at: '2026-12-31T21:59:00Z', current_period_end: null, next_charge_at: null }, false, 'Africa/Lagos', Date.parse('2026-12-22T12:00:00Z'), 10).fact).toBe('Your 10 days, to 31 Dec');
    expect(membershipFact({ id: 's', status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01', current_period_end: null, next_charge_at: null }, false, 'Africa/Lagos', Date.parse('2026-12-28T12:00:00Z'), 10).fact).toBe('Your 10 days start 1 Jan');
    expect(fact({ status: 'trialing', under_notice: true, trial_ends_at: '2026-12-31T21:59:00Z' }).fact).toBe('Free to 31 Dec');
    // NEWCOMERS: a practice tick before 1 January: when the 10 days start; from that day, as before.
    expect(membershipFact(sub({ status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01' }), false, 'Africa/Lagos', NOW, 10).fact).toBe('Your 10 days start 1 Jan');
    expect(membershipFact(sub({ status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2027-01-01' }), false, 'Africa/Lagos', Date.parse('2027-01-02T12:00:00Z'), 10).fact).toBe('Your 10 days, to 10 Jan');
    for (const status of ['past_due', 'blocked'] as const) expect(fact({ status })).toMatchObject({ fact: 'Payment due', due: true });
    expect(fact({ status: 'cancelled', current_period_end: '2027-01-14T09:00:00Z' }).fact).toBe('Ends 13 Jan');
    expect(fact({ status: 'cancelled', trial_ends_at: '2027-01-14T09:00:00Z' }).fact).toBe('Ends 14 Jan'); // a free trial: the day it ends
    expect(fact({ status: 'active' }, true)).toEqual({ fact: 'No fee', rest: 'you help run this group' });
    // NO-FEE: an ordinary member the owner has made free.
    expect(membershipFact(null, false, 'Africa/Lagos', NOW, undefined, true)).toEqual({ fact: 'No fee', rest: 'set by the owner' });
  });

  it('claims nothing it doesn’t know', () => {
    expect(fact(undefined)).toEqual({ rest: 'Plan, payments and receipts' });
    expect(fact(null)).toEqual({ rest: 'Plan, payments and receipts' });
    expect(leaveFact(undefined).fact).toBeUndefined();
    expect(medalsFact(undefined).fact).toBeUndefined();
    expect(buddyToday(null)).toBeNull();
  });

  it('leave, medals and the buddy', () => {
    expect(leaveFact(1).fact).toBe('1 leave day');
    expect(leaveFact(0).fact).toBe('0 leave days');
    expect(medalsFact(2).fact).toBe('2 earned');
    expect(medalsFact(0)).toEqual({ rest: 'Every belt and milestone still ahead' });
    expect(buddyToday(100)).toBe('on track today');
    expect(buddyToday(85)).toBe('85% today'); // a must-do may still be open
    expect(buddyToday(0)).toBe('0% today');
  });

  it('seven boxes ending today, across a month', () => {
    const boxes = lastSevenDays('2027-01-02', [{ day: '2026-12-31', status: 'missed' }, { day: '2027-01-01', status: 'met' }, { day: '2026-12-30', status: 'leave' }]);
    expect(boxes.map((b) => b.letter).join('')).toBe('SMTWTFS');
    expect(boxes.map((b) => b.state)).toEqual([undefined, undefined, undefined, 'off', 'missed', 'on', 'today']);
    expect(boxes.slice(3).map((b) => b.said)).toEqual(['Wednesday: didn\'t count', 'Thursday: missed', 'Friday: on track', 'Saturday: today']);
  });

  it('counts out of the days that counted, and says what is true when there are none', () => {
    const line = (results: Parameters<typeof lastSevenLine>[0], member = { fresh: false, starts: true, today: true }) => lastSevenLine(results, '2027-01-02', member);
    expect(line([{ day: '2026-12-31', status: 'missed' }, { day: '2027-01-01', status: 'met' }, { day: '2026-12-30', status: 'leave' }])).toBe('1 of 2 days on track');
    expect(line([{ day: '2027-01-01', status: 'perfect' }])).toBe('1 of 1 day on track');
    expect(line([{ day: '2027-01-01', status: 'paused' }])).toBe('No days counted');
    expect(line([], { fresh: true, starts: true, today: false })).toBe('Your first day is tomorrow');
    expect(line([], { fresh: true, starts: true, today: true })).toBe('Your first day is today');
    expect(line([], { fresh: true, starts: false, today: false })).toBe('No days yet');
  });
});
