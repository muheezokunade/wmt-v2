import { describe, expect, it } from 'vitest';
import { usesTestPayments } from './adminPayments';

describe('REFUND-UI: only a build on Paystack test keys can refund from the app', () => {
  it('is on for a test key, and off for a live key, no key or anything else', () => {
    expect(usesTestPayments('pk_test_abc')).toBe(true);
    expect(usesTestPayments('pk_live_abc')).toBe(false);
    expect(usesTestPayments('')).toBe(false);
    expect(usesTestPayments(undefined)).toBe(false);
  });
});
