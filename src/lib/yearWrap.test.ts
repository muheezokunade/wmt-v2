import { describe, expect, it } from 'vitest';
import { wrapOnToday, wrapYear } from './wrapDay';
import { wrapExtras } from './yearWrap';

describe('YEAR-WRAP: worked out from their own rows', () => {
  it('counts days on track by month, and each time they came back after missing', () => {
    const days = [['2026-01-01', 'met'], ['2026-01-02', 'missed'], ['2026-01-03', 'missed'], ['2026-01-04', 'free'], ['2026-01-05', 'perfect'], ['2026-02-01', 'missed'], ['2026-02-02', 'paused'], ['2026-02-03', 'met'], ['2026-02-04', 'missed']]
      .map(([day, status]) => ({ day: day!, status: status! }));
    const x = wrapExtras([...days].reverse(), [], []);
    expect(x.months.slice(0, 3)).toEqual([2, 1, 0]);
    expect(x.comebacks, 'two missed days in a row are one return; one still missed is none').toBe(2);
  });

  it('finds the action they came back to most, under the same words each month, and never a prayer', () => {
    const tasks = [{ id: 'f', title: 'Fajr' }, { id: 's', title: 'Pray Isha in the masjid' }, { id: 'a', title: 'Read Qur’an ' }, { id: 'b', title: 'read  Qur’an' }, { id: 'w', title: 'Walk' }, { id: 'h', title: 'Tahajjud' }, { id: 'j', title: 'Salaah on time' }];
    const ticks = [...Array(30).fill('f'), ...Array(20).fill('s'), ...Array(18).fill('h'), ...Array(16).fill('j'), ...Array(4).fill('a'), ...Array(3).fill('b'), ...Array(6).fill('w')].map((task_id: string) => ({ task_id }));
    const x = wrapExtras([], ticks, tasks);
    expect(x.ticks).toBe(97);
    expect(x.top).toEqual({ title: 'Read Qur’an', times: 7 });
    expect(wrapExtras([], ticks.slice(-3), tasks).top, 'three times is no habit').toBeNull();
  });
});

describe('YEAR-WRAP: when it is offered', () => {
  it('on Today from 31 December to 10 January, to anyone here before the year ended', () => {
    const before = '2026-03-02T09:00:00Z';
    expect(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-10', '2027-01-11', '2027-06-05'].map((d) => wrapOnToday(d, before))).toEqual([null, 2026, 2026, 2026, null, null]);
    expect(wrapOnToday('2027-01-05', '2026-12-31T22:59:00Z')).toBe(2026);
    expect(wrapOnToday('2027-01-05', '2026-12-31T23:00:00Z')).toBeNull();
    expect(wrapOnToday('2027-01-05', undefined)).toBeNull();
  });

  it('in Goals, January still opens the year that just ended', () => {
    expect([new Date(2026, 11, 31), new Date(2027, 0, 31), new Date(2027, 1, 1)].map(wrapYear)).toEqual([2026, 2026, 2027]);
  });
});
