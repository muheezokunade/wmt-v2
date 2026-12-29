import { describe, expect, it } from 'vitest';
import { paidTo, usesTestPayments } from './adminPayments';
import { longDate } from './membershipWords';

describe('REFUND-UI: only a build on Paystack test keys can refund from the app', () => {
  it('is on for a test key, and off for a live key, no key or anything else', () => {
    expect(usesTestPayments('pk_test_abc')).toBe(true);
    expect(usesTestPayments('pk_live_abc')).toBe(false);
    expect(usesTestPayments('')).toBe(false);
    expect(usesTestPayments(undefined)).toBe(false);
  });
});

describe('PAID-UP-TO: admin Payments says the last paid day as the member\u2019s page does', () => {
  const now = new Date(2027, 0, 20, 12).getTime();
  it('a month ending at the 11pm lock covers that day; one ending at midnight, the day before', () => {
    expect(longDate(paidTo(new Date(2027, 1, 10, 23).toISOString(), now))).toBe('10 February 2027');
    expect(longDate(paidTo(new Date(2027, 1, 11, 0).toISOString(), now))).toBe('10 February 2027');
    expect(longDate(paidTo(new Date(2027, 1, 10, 22, 30).toISOString(), now, '22:30'))).toBe('10 February 2027');
    expect(longDate(paidTo(new Date(2027, 1, 10, 22).toISOString(), now, '22:00:00'))).toBe('10 February 2027');   // closes at 10pm
    expect(longDate(paidTo(new Date(2027, 1, 10, 22).toISOString(), now))).toBe('9 February 2027');
  });
});
