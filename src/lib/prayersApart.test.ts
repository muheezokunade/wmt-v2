import { describe, expect, it } from 'vitest';
import { EXCUSED_LINE, PRAYERS_APART_FROM, everyDayLine, prayersApartFor, prayersApartNow, prayersApartOn, rulesDay, withRulesDay, wmtDay } from './prayersApart';

describe('PRAYERS-APART: the start date for the words', () => {
  it('is 1 January 2027, the database\'s prayers_apart_from', () => {
    expect(PRAYERS_APART_FROM).toBe('2027-01-01');
  });

  it('applies from the start date, never before, and never with no date', () => {
    expect(prayersApartOn('2027-01-01', null)).toBe(false);
    expect(prayersApartOn('2026-12-31', '2027-01-01')).toBe(false);
    expect(prayersApartOn('2027-01-01', '2027-01-01')).toBe(true);
    expect(prayersApartOn('2027-03-15', '2027-01-01')).toBe(true);
  });

  it('goes by the day in Lagos: 11pm UTC on 31 December is already 1 January there', () => {
    expect(wmtDay(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31');
    expect(wmtDay(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(prayersApartNow(new Date('2026-12-31T22:59:00Z'))).toBe(false);
    expect(prayersApartNow(new Date('2026-12-31T23:00:00Z'))).toBe(true);
    expect(prayersApartNow(new Date('2027-06-01T12:00:00Z'), null)).toBe(false);
  });

  it('"Every day counts": the old line before the date, the new one from it, each saying it once', () => {
    expect(everyDayLine(new Date('2026-12-31T12:00:00Z'))).toBe('Small tasks around your five prayers.\nTick off 80% by 11pm.');
    expect(everyDayLine(new Date('2027-01-01T12:00:00Z'), undefined, true)).toBe('Your five prayers, and small tasks around them.\nTick all five, and 80% of your tasks, by 11pm.');
    expect(everyDayLine(new Date('2027-01-03T12:00:00Z'))).toBe('Your five prayers, and small tasks around them.\nTick off 80% of your tasks by 11pm.');
  });

  it('the excused line names nobody and no reason beyond the switch itself', () => {
    expect(EXCUSED_LINE).toBe('Sisters who aren’t praying are covered: they turn on Excused days, and only they can see it.');
  });
});

describe('PRAYERS-APART: the rules pages opened from Welcome go by its ?day (Reviewer, 28 Dec 05:40)', () => {
  const lagosNewYear = new Date('2026-12-31T23:30:00Z');   // already 1 January in Lagos
  it('reads a real day and nothing else', () => {
    expect(rulesDay('?day=2026-12-31')).toBe('2026-12-31');
    expect([rulesDay(''), rulesDay('?day='), rulesDay('?day=tomorrow'), rulesDay('?day=2026-13-45'), rulesDay('?day=2026-12-31x')]).toEqual([null, null, null, null, null]);
  });
  it('the day wins over Lagos either way; without it, Lagos as before', () => {
    expect(prayersApartFor('?day=2026-12-31', lagosNewYear)).toBe(false);
    expect(prayersApartFor('?day=2027-01-01', new Date('2026-12-30T12:00:00Z'))).toBe(true);
    expect(prayersApartFor('', lagosNewYear)).toBe(true);
    expect(prayersApartFor('?day=nonsense', lagosNewYear)).toBe(true);
  });
  it('Terms and Our rules keep it on their links to each other, and only when it is there', () => {
    expect(withRulesDay('/rules', '?day=2027-01-01')).toBe('/rules?day=2027-01-01');
    expect(withRulesDay('/terms', '')).toBe('/terms');
  });
});
