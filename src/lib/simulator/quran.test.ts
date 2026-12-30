// GOAL-SIM 1b: Qur'an reading. Readings begin again at page 1; memorisation stops at the end; activities never mix.
import { describe, expect, it } from 'vitest';
import { aboutDate, canAdd, keepFor, khatmDate, memorisationCap, readingFinish, readingsFinished, readingsSplit, readingsWords } from './quran';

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

describe('GOAL-SIM Qur\'an: their own pace or a plan (Reviewer #830 07:16)', () => {
  it('their own pace never goes through how often they read: the missed days are already in it', () => {
    expect(keepFor({ kind: 'own', perDay: 4.3 })).toBe(1);
    expect(keepFor({ kind: 'plan', perDay: 4.3, keep: 0.8 })).toBe(0.8);
    // From page 120 at their own 4.3 a day: 484 left, 113 days.
    expect(readingFinish(120, { kind: 'own', perDay: 4.3 }, '2026-12-29')).toBe(readingFinish(120, { kind: 'plan', perDay: 4.3, keep: 1 }, '2026-12-29'));
    expect(readingFinish(120, { kind: 'own', perDay: 4.3 }, '2026-12-29')).toBe('2027-04-20');
    expect(readingFinish(120, { kind: 'plan', perDay: 4.3, keep: 0.8 }, '2026-12-29')).toBe('2027-05-18');
  });

  it('a period\'s pages as they are: full readings and the pages of the next', () => {
    expect(readingsSplit(1168.7)).toEqual({ pages: 1168, full: 1, next: 564 });
    expect(readingsSplit(603)).toEqual({ pages: 603, full: 0, next: 603 });
    expect(readingsSplit(1208)).toEqual({ pages: 1208, full: 2, next: 0 });
  });

  it('"About 18 May", with the year only past 11 months', () => {
    expect(aboutDate('2027-05-18', '2026-12-29')).toBe('18 May');
    expect(aboutDate('2027-11-28', '2026-12-29')).toBe('28 Nov');
    expect(aboutDate('2027-12-01', '2026-12-29')).toBe('1 Dec 2027');
  });
});

import { readingsFrom, readingsFromWords } from './quran';
describe('GOAL-SIM (Claude 4\'s read, 3): readings counted from where they are', () => {
  it('from page 500, 1,168 pages: this reading and 1 more, and 460 pages of the next', () => {
    expect(readingsFinished(500, 1168)).toBe(2);
    const r = readingsFrom(500, 1168.4);
    expect(r).toEqual({ pages: 1168, reach: 604, finishes: true, more: 1, next: 460 });
    expect(readingsFromWords(r)).toBe('That finishes this reading and 1 more, and 460 pages of the next.');
  });
  it('singular and plural, and the edges', () => {
    expect(readingsFromWords(readingsFrom(0, 1168))).toBe('That finishes this reading, and 564 pages of the next.');
    expect(readingsFromWords(readingsFrom(0, 604))).toBe('That finishes this reading.');
    expect(readingsFromWords(readingsFrom(0, 605))).toBe('That finishes this reading, and 1 page of the next.');
    expect(readingsFromWords(readingsFrom(4, 1808))).toBe('That finishes this reading and 2 more.');
    expect(readingsFromWords(readingsFrom(100, 300))).toBe('That takes you to page 400 of 604.');
    expect(readingsFromWords(readingsFrom(604, 0))).toBe('That finishes this reading.');
  });
});
