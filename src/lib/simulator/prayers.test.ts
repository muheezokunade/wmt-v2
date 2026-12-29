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

  // Reviewer 14:18: his 53 titles, as he gave them, both ways.
  it.each([
    'Salah', 'Solah', 'Daily salah', 'Salat in congregation', 'My salah in the masjid', 'Namaz', 'Sallah',
    'Pray 5 times a day', 'Pray five times daily', '5 salawat', 'All five obligatory salah',
    'Pray all my prayers', 'Observe my prayers', 'Never miss a prayer', 'Pray with jamaah',
    'Pray at Fajr', 'Pray at Fajr time',
    'Jum’ah', 'Dhur', 'Thuhr', 'Esha', 'Maghreb', 'Subhi', 'Salatul Asr', 'Salāh on time', 'Ṣalāt al-ʿAṣr',
  ])('Reviewer\'s list: "%s" is a prayer', (title) => {
    expect(isPrayerTitle(title)).toBe(true);
  });

  it.each([
    'Read Surah Al-Asr', 'Memorise Al-‘Asr', 'Read Surat Al-Asr', 'Revise Suratul Asr', 'Sunnah prayers', 'Pray 2 rakah duha',
    'Tahajjud', 'Witr before sleeping', 'Dhikr after salah', 'Read a page after prayer', 'Revise between Maghrib and Isha',
    'Walk at Maghrib', 'Read by Isha',
  ])('Reviewer\'s list: "%s" is not', (title) => {
    expect(isPrayerTitle(title)).toBe(false);
  });

  // Reviewer 14:53: reading goals tied to the prayers are what the simulator is for. After "after", "before" or "between",
  // every, each, all, the, my, your, any, five, 5, daily, fard or obligatory may come before the prayer.
  it.each([
    'Read 1 page after every salah', 'Read 2 pages after each prayer', 'Read 4 pages after every fard salah',
    '10 minutes of Qur’an before each prayer', 'Read a page after all five prayers', 'Revise after the 5 daily prayers',
    'Dhikr after any salah', 'Read 3 pages after every Fajr', 'Read between each prayer', 'Read after my obligatory prayers',
  ])('Reviewer 14:53: "%s" can be simulated', (title) => {
    expect(isPrayerTitle(title)).toBe(false);
    expect(simulable({ title })).toBe(true);
  });

  it.each(['Prayer journal', 'Pray after every meal', 'Pray before each meal', 'Salah after every adhan'])(
    'Reviewer 14:53: "%s" stays a prayer', (title) => {
      expect(isPrayerTitle(title)).toBe(true);
    });

  // Every title the coach's own rule catches (workers/coach/src/check.ts on #1035, PRAYER, FIVE and BUILT_IN, copied
  // here as they are) is caught here too. The coach's rule is narrower on purpose, so it isn't shared.
  it('every title the coach catches is caught here', () => {
    const PRAYER = "(?:fajr|subhi?|asuba|zuhri?|dhuhr|zuhur|azahar|asri?|la'?asar|maghrib|magh?riba?|magariba|isha'?[ai]?|jumu'?ah|jumm?ah)";
    const FIVE = `(?:(?:a|any|all|of|my|your|the|each|every|five|5|daily|obligatory|fard) )*(?:${PRAYER}(?:(?:,| and|, and| &) (?:the )?${PRAYER})*(?: (?:prayers?|sala[ht]s?))?|sallar (?:asuba|azahar|la'?asar|magariba|isha'?i?)|prayers?|sala[ht]s?|(?:five|5) times)`;
    const BUILT_IN = new RegExp(`^(?:(?:pray|ki ?run|ki irun|yi salla[rh]?|yi|perform|observe|offer|say|do|keep|keep up|complete|tick|don't miss|do not miss|never miss) )?${FIVE}$`);
    const coach = (title: string) => BUILT_IN.test(title.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''));
    const names = ['fajr', 'subh', 'subhi', 'asuba', 'zuhr', 'zuhri', 'dhuhr', 'zuhur', 'azahar', 'asr', 'asri', 'asar', "la'asar", 'laasar',
      'maghrib', 'magrib', 'magriba', 'maghriba', 'magariba', 'isha', "isha'a", 'ishai', "isha'i", 'jumuah', "jumu'ah", 'jumah', 'jummah'];
    const verbs = ['', 'pray ', 'ki run ', 'kirun ', 'ki irun ', 'yi sallar ', 'yi salla ', 'yi ', 'perform ', 'observe ', 'offer ', 'say ', 'do ', 'keep ', 'keep up ', 'complete ', 'tick ', "don't miss ", 'do not miss ', 'never miss '];
    const titles = [
      ...verbs.flatMap((v) => names.flatMap((n) => [`${v}${n}`, `${v}${n} prayer`, `${v}the ${n} salat`, `${v}my ${n} and ${names[(names.indexOf(n) + 3) % names.length]}`])),
      ...verbs.flatMap((v) => ['prayers', 'salah', 'salat', 'salats', 'five times', '5 times', 'all prayers', 'the five daily prayers', 'my obligatory prayers',
        'sallar asuba', 'sallar azahar', 'sallar laasar', 'sallar magariba', 'sallar isha'].map((x) => `${v}${x}`)),
      'Fájr', 'Ìshà', 'Kí ìrun',
    ];
    const caught = titles.filter(coach);
    expect(caught.length).toBeGreaterThan(600);
    expect(caught.filter((title) => !isPrayerTitle(title))).toEqual([]);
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
