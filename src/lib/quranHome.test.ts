import { describe, expect, it } from 'vitest';
import { surahAtPage, weekSummary } from './quran';
import { meetingTime } from '../routes/quran/Circle';

// UX-GROW (Qur'an home board, #712): the lines under the khatm, the last 7 days and the circle meeting.
describe('Qur’an home', () => {
  it('names the surah a Mushaf page is in', () => {
    expect(surahAtPage(1)).toBe('Al-Fatihah');
    expect(surahAtPage(2)).toBe('Al-Baqarah');
    expect(surahAtPage(134)).toBe("Al-An'am");
    expect(surahAtPage(604)).toBe('An-Nas');
  });

  it('counts the days in a row up to today, or up to yesterday while today has none', () => {
    const week = (...pages: number[]) => pages.map((n) => ({ pages: n }));
    expect(weekSummary(week(8, 5, 0, 6, 4, 6, 2))).toEqual({ inARow: 4, pages: 31 });
    expect(weekSummary(week(8, 5, 0, 6, 4, 6, 0))).toEqual({ inARow: 3, pages: 29 });
    expect(weekSummary(week(0, 0, 0, 0, 0, 3, 0))).toEqual({ inARow: 1, pages: 3 });
    expect(weekSummary(week(0, 0, 0, 0, 0, 0, 0))).toEqual({ inARow: 0, pages: 0 });
  });

  it('gives a meeting as "Friday 25 Dec, 8:00pm" in her own time', () => {
    const tz = process.env.TZ;
    expect(meetingTime('2026-12-25T19:00:00Z')).toMatch(/^Friday 25 Dec, \d{1,2}:00(am|pm)$/);
    process.env.TZ = tz;
  });
});
