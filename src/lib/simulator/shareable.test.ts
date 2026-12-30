import { describe, expect, it } from 'vitest';
import { futureCard, MOST_ON_CARD, sensitive, shareables } from './shareable';
import type { Projection } from './projection';

const line = (title: string, more: Partial<Projection> = {}, pillar: 'faith' | 'health' | 'learning' | 'work' = 'learning'): Projection => ({
  v: 1, key: `goal:${title}`, goal: { id: title, title, pillar }, activity: 'general', unit: 'pages', asOf: '2027-01-31', recorded: { amount: 100, from: '2027-01-01' }, date: '2027-12-31',
  projected: 2200, ifAll: 2700, basis: 'own', rate: 0.8, perWeek: 56, counts: [], capped: false, ...more,
});
const ticked = (p: Projection) => shareables([p], false)[0]?.ticked;

describe('GOAL-SIM 3: the share card', () => {
  it('lists what they do, with work and learning ticked', () => {
    expect(shareables([line('Read more'), line('Write', { unit: 'pages' }, 'work')], false)).toEqual([
      { key: 'goal:Read more', title: 'Read more', words: 'about 9 books', ticked: true, until: '2027-12-31' },
      { key: 'goal:Write', title: 'Write', words: 'about 9 books', ticked: true, until: '2027-12-31' }]);
  });
  it('starts faith, money and health unticked, whatever area they were put under', () => {
    expect(ticked(line('Read more', {}, 'faith'))).toBe(false);
    expect(ticked(line('Read more', {}, 'health'))).toBe(false);
    for (const title of ['Memorise Juz 30', 'Learn Arabic', 'Morning adhkar', 'Save for rent', 'Pay my debts', 'Lose weight', 'Take my pills', 'Walk more', 'Stop smoking', 'Read Surah Al-Kahf']) {
      expect(ticked(line(title)), title).toBe(false);
    }
    expect(ticked(line('Side project', { unit: '₦' }, 'work'))).toBe(false);
    expect(ticked(line('Evenings', { counts: [{ series: 's', title: 'Read Qur’an', amount: 2, schedule: { kind: 'daily' } }] }))).toBe(false);
    expect(ticked(line('Read', { activity: 'quran-reading' }))).toBe(false);
    expect(sensitive(line('x', { goal: null, key: 'page-tracker', activity: 'quran-reading' }))).toBe(true);
  });
  it('never lists a prayer, in the goal or in its actions', () => {
    expect(shareables([line('Pray on time', { unit: 'prayers' }, 'faith'), line('Mornings', { counts: [{ series: 's', title: 'Pray Fajr', amount: 1, schedule: { kind: 'daily' } }] })], false)).toEqual([]);
    for (const title of ['Tahajjud', 'Pray after Fajr', 'Pray Duha before work', 'Asr at the masjid', 'Salah on time', 'Rak’ahs at night']) expect(shareables([line(title)], false), title).toEqual([]);
    // Only when it's done.
    for (const title of ['Walk after Asr', 'Read between Maghrib and Isha', 'Write before every salah']) expect(shareables([line(title)], false), title).toHaveLength(1);
  });
  it('lists nothing of faith when they asked for no worship cards', () => {
    expect(shareables([line('Memorise Juz 30'), line('Read', { activity: 'quran-reading' }), line('Read more')], true).map((x) => x.title)).toEqual(['Read more']);
  });
  it('never calls the Qur’an’s pages books, and lists nothing that adds nothing', () => {
    expect(shareables([line('Read Qur’an', {}, 'faith')], false)[0]!.words).toBe('about 2,300 pages');
    expect(shareables([line('Read more', { projected: 0 })], false)).toEqual([]);
  });
  it('has only what they chose on it, and there’s no card for nothing', () => {
    const [a, b] = shareables([line('Read more'), line('Save', { unit: '₦' }, 'work')], false);
    const card = futureCard([a!], '2027-01-31')!;
    expect(card).toMatchObject({ label: 'IF I KEEP GOING', title: 'By the end of the year', visual: { kind: 'lines', lines: ['Read more: about 9 books'] } });
    expect(JSON.stringify(card)).not.toContain(b!.title + ':');
    expect(futureCard([], '2027-01-31')).toBeNull();
    expect((futureCard(Array(9).fill(a), '2027-01-31')!.visual as { lines: string[] }).lines).toHaveLength(MOST_ON_CARD);
  });
  it('says no rate, reward, promise or comparison', () => {
    expect(JSON.stringify(futureCard(shareables([line('Read more')], false), '2027-01-31'))).not.toMatch(/in 10|%|reward|hasanat|\bwill\b|behind|than/i);
  });
});
