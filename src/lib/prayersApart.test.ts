import { afterEach, describe, expect, it, vi } from 'vitest';
import { everyDayLine, prayersApartFrom, prayersApartNow, prayersApartOn, wmtDay } from './prayersApart';

afterEach(() => vi.unstubAllEnvs());

describe('PRAYERS-APART: the start date for the words', () => {
  it('is empty until it is set, and only a real date counts', () => {
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '');
    expect(prayersApartFrom()).toBeNull();
    for (const bad of ['yes', '2027-1-1', '1 January 2027', ' 2027-01-01']) {
      vi.stubEnv('VITE_PRAYERS_APART_FROM', bad);
      expect(prayersApartFrom(), bad).toBeNull();
    }
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '2027-01-01');
    expect(prayersApartFrom()).toBe('2027-01-01');
  });

  it('applies from the start date, never before, and never with no date', () => {
    expect(prayersApartOn('2027-01-01', null)).toBe(false);
    expect(prayersApartOn('2026-12-31', '2027-01-01')).toBe(false);
    expect(prayersApartOn('2027-01-01', '2027-01-01')).toBe(true);
    expect(prayersApartOn('2027-03-15', '2027-01-01')).toBe(true);
  });

  it('goes by the day in Lagos: 11:30pm UTC on 31 December is already 1 January there', () => {
    expect(wmtDay(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31');
    expect(wmtDay(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '2027-01-01');
    expect(prayersApartNow(new Date('2026-12-31T22:59:00Z'))).toBe(false);
    expect(prayersApartNow(new Date('2026-12-31T23:00:00Z'))).toBe(true);
  });

  it('"Every day counts": the old line before the date, the new one from it', () => {
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '2027-01-01');
    expect(everyDayLine(new Date('2026-12-31T12:00:00Z'))).toBe('Small tasks around your five prayers.\nTick off 80% by 11pm.');
    expect(everyDayLine(new Date('2027-01-01T12:00:00Z'))).toBe('All five prayers, and small tasks around them.\nTick all five and 80% of your tasks by 11pm.');
  });
});
