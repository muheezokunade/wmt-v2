// GOAL-SIM 1b: Qur'an reading. Readings begin again at page 1; memorisation stops at the end; activities never mix.
import { describe, expect, it } from 'vitest';
import { canAdd, khatmDate, memorisationCap, readingsFinished, readingsWords } from './quran';

describe('GOAL-SIM Qur\'an: reading', () => {
  it('the khatm date from their place and pace', () => {
    // 604 pages at 4 a day from page 0: 151 days.
    expect(khatmDate(0, { perDay: 4, start: '2027-01-01' }, 1)).toBe('2027-05-31');
    // Half way, 20 a day: 302 left, 16 days (15.1 rounds up to the day it's reached).
    expect(khatmDate(302, { perDay: 20, start: '2027-01-01' }, 1)).toBe('2027-01-16');
    expect(khatmDate(604, { perDay: 1, start: '2027-01-01' }, 1)).toBe('2027-01-01');
    expect(khatmDate(0, { perDay: 0, start: '2027-01-01' }, 1)).toBeNull();
    expect(khatmDate(0, { perDay: 4, start: '2027-01-01' }, 0)).toBeNull();
  });

  it('readings finished in a period begin again at page 1', () => {
    expect(readingsFinished(500, 300)).toBe(1);
    expect(readingsFinished(0, 604)).toBe(1);
    expect(readingsFinished(0, 603)).toBe(0);
    expect(readingsFinished(100, 1208)).toBe(2);
  });

  it('readings in words, never rounded up', () => {
    expect(readingsWords(906)).toBe('about 1 and a half readings');
    expect(readingsWords(905)).toBe('about 1 reading');
    expect(readingsWords(302)).toBe('about half a reading');
    expect(readingsWords(301)).toBe('less than half a reading');
    expect(readingsWords(1208)).toBe('about 2 readings');
  });
});

describe('GOAL-SIM Qur\'an: memorisation and the five activities', () => {
  it('new memorisation stops at 604 less what is memorised', () => {
    expect(memorisationCap(182.5, 0)).toBe(182.5);
    expect(memorisationCap(700, 100)).toBe(504);
    expect(memorisationCap(50, 700)).toBe(0);
  });

  it('reading, memorising, revising, listening and understanding are never added together', () => {
    expect(canAdd('reading', 'reading')).toBe(true);
    expect(canAdd('reading', 'memorising')).toBe(false);
    expect(canAdd('revising', 'memorising')).toBe(false);
  });
});
