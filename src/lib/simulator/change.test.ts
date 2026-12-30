import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { change, endWords, MOVES, snapshotOf, yearEnd, type Snapshot, totalWords } from './change';
import { projectLine, type SimLine } from './projection';

const jan: Snapshot = { goal: 'g', day: '2027-01-02', until: '2027-12-31', recorded: 10, from: '2027-01-01', projected: 1490, activity: 'general', unit: 'pages',
  basis: 'own', rate: 0.8, perWeek: 35, each: 5, series: ['s1'], engine: 1 };
/** The end of the month, with a total (100 of it logged). */
const end = ({ total = 1500, ...more }: Partial<Snapshot> & { total?: number } = {}): Snapshot => ({ ...jan, day: '2027-01-31', recorded: Math.min(100, total), projected: Math.max(0, total - 100), ...more });
const all = (c: ReturnType<typeof change>) => `${c?.then} ${c?.now} ${c?.why}`;

describe('GOAL-SIM 3: the last day a total is for', () => {
  it('is the end of this year until September, and of the next from October', () => {
    expect(yearEnd('2027-01-01')).toBe('2027-12-31');
    expect(yearEnd('2027-09-30')).toBe('2027-12-31');
    expect(yearEnd('2027-10-01')).toBe('2028-12-31');
    expect(endWords('2027-12-31', '2027-03-01')).toBe('the end of the year');
    expect(endWords('2028-12-31', '2027-10-01')).toBe('the end of 2028');
  });
});

describe('GOAL-SIM 3: what changed since the start of the month', () => {
  it('says both numbers in the same words', () => {
    const c = change(jan, end({ total: 2300, rate: 1 }))!;
    expect(c.then).toBe('At the start of January you were heading for about 6 books by the end of the year.');
    expect(c.now).toBe('Now it’s about 9 books.');
  });
  it('says plan when it wasn’t their own pace yet, and the day when they first looked later', () => {
    expect(change({ ...jan, basis: 'plan' }, end())!.then).toBe('At the start of January your plan was for about 6 books by the end of the year.');
    expect(change({ ...jan, day: '2027-01-14' }, end())!.then).toBe('On 14 January you were heading for about 6 books by the end of the year.');
    expect(change({ ...jan, day: '2027-01-07' }, end())!.then).toMatch(/^At the start of January/);
  });
  it('uses pages when either is under a book, and other units as they are', () => {
    const c = change({ ...jan, projected: 390 }, end({ total: 200 }))!;
    expect(c.then).toContain('about 400 pages');
    expect(c.now).toBe('Now it’s about 200 pages.');
    expect(change({ ...jan, unit: '₦', projected: 50_000 }, end({ unit: '₦', total: 80_000 }))!.now).toBe('Now it’s about ₦80,000.');
    expect(change({ ...jan, unit: 'walks', projected: 150 }, end({ unit: 'walks', total: 120 }))!.now).toBe('Now it’s about 120 walks.');
  });
  it('never calls the Qur’an’s pages books', () => {
    const c = change({ ...jan, activity: 'quran-reading' }, end({ activity: 'quran-reading', total: 2300, rate: 1 }))!;
    expect(c.then).toContain('about 1,500 pages');
    expect(c.now).toBe('Now it’s about 2,300 pages.');
  });
  it('says so when the words come out the same', () => {
    expect(change(jan, end({ total: 1510 }))!.now).toBe('It’s still about that.');
  });
  it('names how often they keep it, in the same words up or down', () => {
    expect(change(jan, end({ rate: 1, total: 1870 }))!.why).toBe('You’ve been keeping it every time.');
    expect(change(jan, end({ rate: 0.9, total: 1680 }))!.why).toBe('You’ve been keeping it about 9 days in 10.');
    expect(change(jan, end({ rate: 0.55, total: 1040 }))!.why).toBe('You’ve been keeping it about 5 days in 10.');
    expect(change(jan, end({ rate: 0.5, total: 950 }), false)!.why).toBe('You’ve been keeping it about 5 times in 10.');
  });
  it('names a changed amount, and a changed goal', () => {
    expect(change(jan, end({ perWeek: 56, each: 8, total: 2300 }))!.why).toBe('You changed the amount from 5 pages to 8.');
    expect(change({ ...jan, unit: '₦', each: 500 }, end({ unit: '₦', perWeek: 70, each: 1000, total: 2840 }))!.why).toBe('You changed the amount from ₦500 to ₦1,000.');
    expect(change({ ...jan, perWeek: 15 }, end({ total: 2300, perWeek: 35 }))!.why).toBe('You changed how much you do in a week.');
    expect(change(jan, end({ total: 2300, perWeek: 56, each: null, series: ['s1', 's2'] }))!.why).toBe('You changed the goal.');
  });
  it('gives the same quiet line for a small change, a mixed one, and one nothing here explains', () => {
    expect(change(jan, end({ total: 1460 }))!.why).toBe(MOVES);
    expect(change(jan, end())!.why).toBe(MOVES);
    expect(change(jan, end({ total: 1300 }))!.why).toBe(MOVES);                                 // kept as often, and fewer came
    expect(change(jan, end({ total: 1400, rate: 1, perWeek: 24, each: 4 }))!.why).toBe(MOVES);  // one up, one down
  });
  it('compares nothing without a snapshot, or with one that means something else', () => {
    expect(change(null, end())).toBeNull();
    expect(change(jan, null)).toBeNull();
    for (const other of [{ goal: 'h' }, { unit: 'minutes' }, { until: '2028-12-31' }, { from: '2028-01-01' }, { activity: 'quran-reading' }, { engine: 2 }, { day: jan.day }]) {
      expect(change(jan, end(other))).toBeNull();
    }
    expect(change({ ...jan, recorded: 0, projected: 0 }, end())).toBeNull();
  });
  it('never blames, compares with anyone, promises, or says why a day didn’t count, whatever the numbers', () => {
    for (const total of [1, 300, 900, 1499, 1500, 2600, 9000]) for (const rate of [0, 0.35, 0.8, 1]) for (const perWeek of [7, 35, 70]) for (const basis of ['own', 'plan'] as const) {
      expect(all(change(jan, end({ total, rate, perWeek, each: perWeek / 7, basis })))).not
        .toMatch(/behind|only|just|fail|miss|less|lost|drop|fell|should|must|will\b|everyone|others|average|excus|pause|leave|day off|reward/i);
    }
  });
  it('takes in nothing about excused days or pauses, so no line can depend on them', () => {
    const code = readFileSync('src/lib/simulator/change.ts', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(code).not.toMatch(/excus|pause|leave|pardon|free|\boff\b/i);
  });
});

describe('GOAL-SIM 3: what’s kept of a projection', () => {
  const line: SimLine = { key: 'goal:g', goal: { id: 'g', title: 'Read more', pillar: 'learning' }, activity: 'general', unit: 'pages', recorded: { amount: 10, from: '2027-01-01' },
    counts: [{ series: 's1', title: 'Read', amount: 5, schedule: { kind: 'daily' } }], ownRate: 0.8 };
  const at = (more: Partial<SimLine> = {}) => projectLine({ ...line, ...more }, { kind: 'own', otherwise: 0.8 }, '2027-01-02', '2027-12-31');
  it('is the engine’s own numbers, with no title', () => {
    const kept = snapshotOf(at())!;
    expect(kept).toMatchObject({ goal: 'g', day: '2027-01-02', until: '2027-12-31', recorded: 10, rate: 0.8, perWeek: 35, each: 5, series: ['s1'], engine: 1, basis: 'own' });
    expect(kept.projected).toBeCloseTo(363 * 4);
    expect(JSON.stringify(kept)).not.toContain('Read');
  });
  it('is nothing for the page tracker, an action shown by itself, or an empty goal', () => {
    expect(snapshotOf(at({ goal: null, key: 'page-tracker', ownPerDay: 4 }))).toBeNull();
    expect(snapshotOf(at({ key: 'action:s1' }))).toBeNull();
    expect(snapshotOf(at({ counts: [], recorded: { amount: 0, from: '2027-01-01' } }))).toBeNull();
  });
  it('two members with the same pace get the same words, one with days off booked and one who simply did fewer', () => {
    const off = { ...end(), ...snapshotOf(projectLine({ ...line, recorded: { amount: 100, from: '2027-01-01' }, off: [{ from: '2027-02-10', to: '2027-04-30' }] }, { kind: 'own', otherwise: 0.8 }, '2027-01-31', '2027-12-31'))! };
    const fewer = end({ total: off.recorded + off.projected });
    expect(change(jan, off)).toEqual(change(jan, fewer));
    expect(change(jan, off)!.why).toBe(MOVES);
  });
});

it('a total is a whole number from 10 up, rounded down, as everywhere in the simulator', () => {
  expect(totalWords(427.6, 'ayat', false)).toBe('427 ayat');
  expect(totalWords(2241.96, 'pages', false)).toBe('2,241 pages');
  expect(totalWords(9.5, 'juz', false)).toBe('9.5 juz');
});
