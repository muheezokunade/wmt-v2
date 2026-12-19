// FINISH-YOU: the sums behind History and insights and the coin history.
import { describe, expect, it } from 'vitest';
import { baseKey, calendarOf, coinEntries, insightsOf, markOf, memberReason, totalsByMonth, weekdayOf, type HistoryDay } from './history';

const d = (day: string, status: HistoryDay['status']): HistoryDay => ({ day, status, pct: 0 });

describe('FINISH-YOU: history sums', () => {
  it('marks: slept off wins, grace counts as leave, the rest are free', () => {
    expect(markOf('met', true)).toBe('slept_off');
    expect(markOf('perfect', false)).toBe('on_track');
    expect(markOf('missed', false)).toBe('missed');
    expect(markOf('pardoned', false)).toBe('leave');
    expect(markOf('no_tasks', false)).toBe('free');
    expect(markOf('paused', false)).toBe('free');
  });

  it('weekdays are Monday first, from the plain date', () => {
    expect(weekdayOf('2026-12-14')).toBe(0); // a Monday
    expect(weekdayOf('2026-12-20')).toBe(6);
  });

  it('no best or hardest weekday when every weekday is the same, or with one week', () => {
    const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map((x) => d(x, 'met'));
    expect(insightsOf(week)).toMatchObject({ bestWeekday: null, hardestWeekday: null, onTrackPct: 100 });
    expect(insightsOf([])).toMatchObject({ since: null, counted: 0, onTrackPct: null });
  });

  it('corrections net to one line; a day that went to zero leaves no line', () => {
    expect(baseKey('day:2026-12-02:c1')).toBe('day:2026-12-02');
    expect(baseKey('bail:abc:f1')).toBe('bail:abc');
    const rows = [
      { amount: 3, key: 'day:2026-12-02', day: '2026-12-02', created_at: '2026-12-02T23:00:00Z' },
      { amount: -3, key: 'day:2026-12-02:c1', day: '2026-12-02', created_at: '2026-12-03T08:00:00Z' },
      { amount: -60, key: 'shop:r1', day: null, created_at: '2026-11-30T23:30:00Z' }, // 1 Dec in Lagos
    ];
    expect(coinEntries(rows)).toEqual([{ key: 'shop:r1', kind: 'shop', amount: -60, day: '2026-12-01', month: '2026-12', reason: null }]);
    expect(totalsByMonth([], rows)).toEqual([{ month: '2026-12', xp: 0, earned: 0, spent: 60 }]);
  });

  it('the calendar runs from her first month to her last, newest first, Monday first', () => {
    const months = calendarOf([d('2026-11-30', 'met'), d('2026-12-01', 'missed')], []);
    expect(months.map((m) => m.month)).toEqual(['2026-12', '2026-11']);
    expect(months[0]).toMatchObject({ lead: 1 }); // 1 Dec 2026 is a Tuesday
    expect(months[0]?.days).toHaveLength(31);
    expect(months[1]?.days.find((x) => x.day === '2026-11-30')?.mark).toBe('on_track');
    expect(months[1]?.days.find((x) => x.day === '2026-11-01')?.mark).toBeNull();
  });

  it('TIDY-LABELS: reasons from the move never say "old app"', () => {
    expect(memberReason('Old app: daily check-in')).toBe('Daily check-in');
    expect(memberReason('old app: streak bonus')).toBe('Streak bonus');
    expect(memberReason('Moved from the old app: coins come from its history')).toBe('Coins from your history');
    expect(memberReason('Old app: coins')).toBe('Coins');
    expect(memberReason('Old app: ')).toBe('Coins from your history');
    expect(memberReason('Day met')).toBe('Day met');
    expect(memberReason(null)).toBeNull();
  });
});
