import { describe, expect, it } from 'vitest';
import { changesSums, MOST_SUMS, SUMS_LABEL, sumLines } from './coachSums';
import type { Snapshot } from './simulator/change';

const snap = (goal: string, more: Partial<Snapshot> = {}): Snapshot => ({ goal, day: '2027-01-02', until: '2027-12-31', recorded: 10, from: '2027-01-01', projected: 2300, activity: 'general', unit: 'pages',
  basis: 'own', rate: 0.8, perWeek: 56, each: 8, series: ['s'], engine: 1, ...more });
const goal = { id: 'g', title: 'Read more' };
const LINE = '"Read more": about 9 books by the end of the year. At their own pace, worked out in your app on 2 January.';

describe('GOAL-SIM 3: what the coach is told of the simulator', () => {
  it('is the engine’s own number, for a goal they ticked', () => {
    expect(sumLines([snap('g'), snap('h')], [goal], '2027-01-20')).toEqual([LINE]);
    expect(sumLines([snap('g', { basis: 'plan' })], [goal], '2027-01-20')[0]).toContain('At their plan');
  });
  it('is nothing for a goal without one, a prayer, money, weight, or a day that has passed', () => {
    expect(sumLines([], [goal], '2027-01-20')).toEqual([]);
    expect(sumLines([snap('g')], [{ id: 'g', title: 'Pray Fajr' }], '2027-01-20')).toEqual([]);
    for (const unit of ['₦', 'naira', 'kg', 'calories']) expect(sumLines([snap('g', { unit })], [goal], '2027-01-20')).toEqual([]);
    expect(sumLines([snap('g')], [goal], '2028-01-02')).toEqual([]);
  });
  it('never says how often they keep it, or anything about days', () => {
    expect(LINE).not.toMatch(/in 10|excus|pause|missed|%/i);
    expect(sumLines(Array.from({ length: 9 }, (_, i) => snap(`g${i}`)), Array.from({ length: 9 }, (_, i) => ({ id: `g${i}`, title: `Goal ${i}` })), '2027-01-20')).toHaveLength(MOST_SUMS);
    expect(SUMS_LABEL).toMatch(/Never change/);
  });
});

/** A fake model: the words it would answer with. Nothing here calls a real one. */
describe('GOAL-SIM 3: a reply never changes a sum', () => {
  it.each([
    ['Your sums say about 9 books by the end of the year. A small amount each day adds up.', null],
    ['That’s about nine books. Shall we keep it as it is?', null],
    ['Reading 8 pages a day is what gets you there. Would mornings suit you?', null],
    ['Let’s say 10 books by the end of the year.', 'sum'],
    ['That’s about ten books.', 'sum'],
    ['You’ll read 9 books this year.', 'promise'],
    ['9 books is guaranteed if you keep going.', 'promise'],
    ['You’re behind on your reading.', 'behind'],
  ] as const)('%s', (said, why) => {
    expect(changesSums(said, [LINE], 'I read 8 pages a day')).toBe(why);
  });
  it('lets them talk of a number they typed themselves', () => {
    expect(changesSums('12 books is a lot. Shall we start small?', [LINE], 'I want to read 12 books')).toBeNull();
  });
  it('changes nothing when there are no sums', () => {
    expect(changesSums('You will do 40 books', [], '')).toBeNull();
  });
});
