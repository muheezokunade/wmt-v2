// GOAL-SIM (Claude 4's read, 2; Reviewer 13:44): no simulator line, link or total for any action that is one of the five
// prayers, however it's worded. Reading "after Fajr" is not a prayer.
import { describe, expect, it } from 'vitest';
import { projectGoal } from './goal';
import { isPrayerTitle, simulable } from './simulable';

describe('GOAL-SIM: the five prayers are never simulated', () => {
  it.each([
    'Fajr in the masjid', 'Pray Fajr', 'Pray Isha with the family', 'Zuhr at work', 'Dhuhr', "Jumu'ah", 'Jumu’ah in the masjid',
    'Asr on time', 'Maghrib with my father', 'Subh in congregation', 'Isha’a', 'Pray the five daily prayers', '5 prayers',
    'Salah on time', 'Pray on time', 'Prayers on time at work', 'Fard prayers', 'Obligatory prayers',
  ])('"%s" is one of the five prayers', (title) => {
    expect(isPrayerTitle(title)).toBe(true);
    expect(simulable({ title })).toBe(false);
  });

  it.each([
    'Read 2 pages after Fajr', 'Walk before Maghrib', 'Revise a page between Maghrib', 'Read a juz', 'Study for 30 minutes',
    'Tahajjud: 2 rakah', 'Pray 2 rakah duha', 'Asking for forgiveness 100 times',
  ])('"%s" is not', (title) => {
    expect(isPrayerTitle(title)).toBe(false);
    expect(simulable({ title })).toBe(true);
  });

  it('a built-in prayer is never simulated, whatever its title', () => {
    expect(simulable({ title: 'Anything', builtin: 'fajr' })).toBe(false);
  });

  it('Claude 4\'s case: "Fajr in the masjid", daily, amount 1, gives no total', () => {
    const goal = { target_unit: 'times', actions: [{ title: 'Fajr in the masjid', schedule: 'daily' as const, days: null, amount: 1 }] };
    expect(projectGoal(goal, 0.8, { start: '2027-01-01', period: { kind: 'days', count: 30 } })).toBeNull();
  });

  it('a prayer beside a reading action: only the reading is added up', () => {
    const goal = { target_unit: 'pages', actions: [
      { title: 'Fajr in the masjid', schedule: 'daily' as const, days: null, amount: 1 },
      { title: 'Read 2 pages after Fajr', schedule: 'daily' as const, days: null, amount: 2 },
    ] };
    const p = projectGoal(goal, 1, { start: '2027-01-01', period: { kind: 'days', count: 10 } })!;
    expect([p.totalIfAll, p.counted]).toEqual([20, 1]);
    expect(p.apart.map((a) => a.title)).not.toContain('Fajr in the masjid');
  });
});
