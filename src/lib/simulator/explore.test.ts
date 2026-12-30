// GOAL-SIM 2: comparing, working back, the dates on the way, and Your Future Self (brief.md, section 20).
import { describe, expect, it } from 'vitest';
import { activityOf } from './activity';
import { addDays, opportunities, project } from './core';
import { dayAtAge, daysForTimes, doable, milestones, otherWays, waysToKeep, weeklyMinutes, workBack, type Target } from './explore';
import { futureOf, type FutureChoices } from './future';
import { newGoalFrom, savedSchedule } from './handover';
import { linesFrom, type SimGoal, type SimRecords } from './lines';
import { projectLine, type SimLine } from './projection';
import { aboutWords, amountWords, BOOKED_NOTE, keptWords, scheduleWords } from './words';

const today = '2026-12-31';
const line = (more: Partial<SimLine> = {}): SimLine => ({
  key: 'goal:g1', goal: { id: 'g1', title: 'Read', pillar: 'learning' }, activity: 'general', unit: 'pages', recorded: { amount: 0, from: '2026-01-01' },
  counts: [{ series: 's', title: 'Read', amount: 1, schedule: { kind: 'daily' } }], ownRate: null, ...more,
});

describe('comparing', () => {
  it('80% is only shown to someone below it', () => {
    expect(waysToKeep(0.6).map((w) => w.id)).toEqual(['own', 'mark', 'all']);
    expect(waysToKeep(0.8).map((w) => w.id)).toEqual(['own', 'all']);
    expect(waysToKeep(0.95).map((w) => w.id)).toEqual(['own', 'all']);
    expect(waysToKeep(1).map((w) => w.id)).toEqual(['own']);
    expect(waysToKeep(null).map((w) => w.id)).toEqual(['mark', 'all']);
  });

  it('other ways are never the way it is, never twice the same, and at most three', () => {
    expect(otherWays({ amount: 10, schedule: { kind: 'daily' } }, 'pages')).toEqual([
      { amount: 5, schedule: { kind: 'daily' } }, { amount: 10, schedule: { kind: 'weekdays' } }, { amount: 20, schedule: { kind: 'perWeek', times: 3 } }]);
    expect(otherWays({ amount: 1, schedule: { kind: 'daily' } }, 'pages')).toEqual([
      { amount: 1, schedule: { kind: 'weekdays' } }, { amount: 2, schedule: { kind: 'perWeek', times: 3 } }]);
    // Monday to Friday chosen by hand is weekdays.
    expect(otherWays({ amount: 4, schedule: { kind: 'days', days: [1, 2, 3, 4, 5] } }, 'pages')).not.toContainEqual({ amount: 4, schedule: { kind: 'weekdays' } });
    expect(otherWays({ amount: 0, schedule: { kind: 'daily' } }, 'pages')).toEqual([]);
  });
});

describe('working back', () => {
  const t = (more: Partial<Target> = {}): Target => ({ target: 5000, done: 0, unit: 'pages', from: '2027-01-01', to: '2027-12-31', schedule: { kind: 'daily' }, rate: 0.8, ...more });

  it('20 books of 250 pages in 365 days at 80% is 17.12 pages, so 18', () => {
    const r = workBack(t());
    expect(r).toMatchObject({ state: 'needs', amount: 18, times: 365, tooMuch: false, instead: [] });
    expect(r.state === 'needs' && r.exact).toBeCloseTo(17.12, 2);
  });

  it('rounds up to something they can do, and what it rounds to always gets there', () => {
    expect([doable('minutes', 17.1), doable('minutes', 3.2), doable('₦', 1137), doable('₦', 111), doable('₦', 6100), doable('steps', 8123), doable('pages', 18)]).toEqual([20, 4, 1150, 120, 6500, 8200, 18]);
    for (const unit of ['pages', 'minutes', '₦', 'steps', 'hours']) for (const target of [37, 400, 5000, 292_000, 3_650_000]) for (const rate of [0.05, 0.35, 0.8, 1]) {
      const r = workBack(t({ target, unit, rate, schedule: { kind: 'days', days: [1, 4] } }));
      expect(r.state === 'needs' && r.amount * r.times * rate).toBeGreaterThanOrEqual(target - 1e-6);
    }
  });

  it('a booked pause is left out of the days there are', () => {
    const off = [{ from: '2027-02-01', to: '2027-03-31' }];
    expect(workBack(t({ off }))).toMatchObject({ times: 306, amount: 21 });
    const tracker = { ...line({ ownPerDay: 2, counts: [] }), off };
    expect(projectLine(tracker, { kind: 'own', otherwise: 0.8 }, today, '2027-12-31').projected).toBe(612);
  });

  it('counts what’s done once, and says when it’s there already', () => {
    expect(workBack(t({ done: 2500 }))).toMatchObject({ amount: 9 });
    expect(workBack(t({ done: 5000 }))).toEqual({ state: 'reached' });
    expect(workBack(t({ done: 9000, to: '2026-01-01' }))).toEqual({ state: 'reached' });
  });

  it('nothing kept, a date gone by and no days chosen are said, never an error or a number', () => {
    expect(workBack(t({ rate: 0 }))).toEqual({ state: 'nothing-kept' });
    expect(workBack(t({ to: '2026-12-31' }))).toEqual({ state: 'no-days' });
    expect(workBack(t({ schedule: { kind: 'days', days: [] } }))).toEqual({ state: 'no-days' });
    expect(workBack(t({ to: '2027-01-02', schedule: { kind: 'days', days: [1] } }))).toEqual({ state: 'no-days' }); // a Friday and a Saturday
  });

  it('more than they’d do: longer, more often or a little less, and each one works', () => {
    const r = workBack(t({ schedule: { kind: 'perWeek', times: 3 }, most: 20 }));
    if (r.state !== 'needs') throw new Error(r.state);
    expect(r.tooMuch).toBe(true);
    expect(r.instead.map((i) => i.kind)).toEqual(['later', 'oftener', 'smaller']);
    for (const i of r.instead) {
      expect(i.amount).toBeLessThanOrEqual(20);
      if (i.kind === 'later') expect(workBack(t({ schedule: { kind: 'perWeek', times: 3 }, most: 20, to: i.date }))).toMatchObject({ tooMuch: false });
      if (i.kind === 'oftener') expect(workBack(t({ schedule: i.schedule, most: 20 }))).toMatchObject({ tooMuch: false });
      if (i.kind === 'smaller') expect(workBack(t({ schedule: { kind: 'perWeek', times: 3 }, target: i.target, most: 20 }))).toMatchObject({ tooMuch: false });
    }
  });

  it('becomes a new goal in the usual shape, with days it can keep', () => {
    expect(savedSchedule({ kind: 'perWeek', times: 3 })).toEqual({ schedule: 'days', days: [1, 3, 5] });
    for (let n = 1; n <= 7; n++) expect(opportunities(daysForTimes(n), '2027-01-04', '2027-01-10')).toBe(n);
    expect(newGoalFrom({ title: '20 books by 31 December 2027', unit: 'pages', choice: { amount: 18, schedule: { kind: 'daily' } }, rate: 0.8, from: '2027-01-01', monthEnd: '2027-01-31' })).toEqual({
      pillar: 'learning', title: '20 books by 31 December 2027', why: '', target_value: 447, target_unit: 'pages',
      actions: [{ title: 'Read 18 pages', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 18 }] });
  });
});

describe('the dates on the way', () => {
  it('are the next few still ahead, in order, and inside the time looked at', () => {
    const m = milestones(line({ recorded: { amount: 120, from: '2026-01-01' }, counts: [{ series: 's', title: 'Read', amount: 3, schedule: { kind: 'daily' } }] }), { kind: 'rate', rate: 1 }, today, '2027-12-31');
    expect(m.map((x) => x.at)).toEqual([250, 500, 1000]);
    expect(m[0]!.date).toBe(addDays(today, 44)); // 130 pages at 3 a day
  });

  it('for a target, its quarters; none when nothing is kept', () => {
    const four = milestones(line({ recorded: { amount: 30, from: '2026-01-01' } }), { kind: 'rate', rate: 1 }, today, '2027-12-31', { target: 100 });
    expect(four.map((x) => x.part)).toEqual([50, 75, 100]);
    expect(milestones(line(), { kind: 'rate', rate: 0 }, today, '2027-12-31')).toEqual([]);
  });

  it('an age is a day one to ten years on, or nothing', () => {
    expect(dayAtAge('2026-12-31', 29, 35)).toBe('2032-12-31');
    expect(dayAtAge('2028-02-29', 29, 30)).toBe('2029-02-28');
    expect([dayAtAge(today, 29, 29), dayAtAge(today, 29, 20), dayAtAge(today, 29, 90), dayAtAge(today, 0, 5)]).toEqual([null, null, null, null]);
  });
});

describe('which activity it is', () => {
  const of = (title: string, goal = 'My goal', unit = 'pages') => activityOf({ title }, { title: goal, target_unit: unit });
  it.each([
    ['Read 2 pages of Qur’an', 'quran-reading'], ['Memorise 3 ayat', 'quran-memorising'], ['Hifz with my teacher', 'quran-memorising'],
    ['Revise the juz you memorised', 'quran-revising'], ['Listen to Surah Al-Kahf', 'quran-listening'], ['Tafsir of one page of the Qur’an', 'quran-understanding'],
    ['Read 10 pages of a book', 'general'], ['Memorise 10 French words', 'general'], ['Walk 20 minutes', 'general'],
  ])('%s: %s', (title, activity) => expect(of(title)).toBe(activity));
  it('the goal says it when the action doesn’t', () => {
    expect(of('Three new lines', 'Memorise Juz Amma')).toBe('quran-memorising');
    expect(of('After Fajr', 'Finish the Qur’an')).toBe('quran-reading');
  });
});

const day = (n: number) => addDays(today, -n);
const goal = (id: string, unit: string, target: number, actions: Array<[string, string, number]>, pillar: SimGoal['pillar'] = 'learning'): SimGoal => ({
  id, title: `Goal ${id}`, pillar, target_value: target, target_unit: unit, actions: actions.map(([series_id, title, amount]) => ({ series_id, title, amount, schedule: 'daily', days: null })) });
const records = (more: Partial<SimRecords> = {}): SimRecords => ({ versions: [], ticks: [], days: [], counts: () => true, off: [], offFor: {}, ...more });

describe('their goals as lines', () => {
  it('no prayer is a line, by its action or by the goal’s unit', () => {
    const { lines } = linesFrom([goal('p', 'prayers on time', 150, [['a', 'Pray Fajr on time', 1], ['b', 'Read 2 pages of a book', 1]], 'faith')], records({ ticks: [{ series: 'a', day: day(1), amount: 1 }, { series: 'b', day: day(1), amount: 1 }] }), today, '2026-01-01', null);
    expect(lines.map((l) => [l.key, l.unit, l.recorded.amount])).toEqual([['action:b', 'times', 1]]);
  });

  it('twenty ticks aren’t twenty launches: shown as times', () => {
    expect(linesFrom([goal('w', 'launch', 1, [['a', 'Two hours of deep work', 1]])], records(), today, '2026-01-01', null).lines[0]).toMatchObject({ unit: 'times', key: 'action:a' });
    expect(linesFrom([goal('w', 'days', 30, [['a', 'Walk after Asr', 1]])], records(), today, '2026-01-01', null).lines[0]).toMatchObject({ unit: 'days', key: 'goal:w' });
  });

  it('memorising and revising in one goal stay apart; new memorisation stops at what’s left of the Mushaf', () => {
    const { lines } = linesFrom([goal('q', 'pages', 60, [['m', 'Memorise a page of Qur’an', 2], ['r', 'Revise 5 pages of Qur’an', 5]], 'faith')],
      records({ ticks: [{ series: 'm', day: day(3), amount: 2 }] }), today, '2026-01-01', null);
    expect(lines.map((l) => [l.key, l.activity, l.most])).toEqual([['goal:q:quran-memorising', 'quran-memorising', 602], ['goal:q:quran-revising', 'quran-revising', undefined]]);
  });

  const reading = [goal('r', 'pages', 60, [['read', 'Read 2 pages of Qur’an', 2]], 'faith')];
  it('the same reading is in it once, from the page tracker', () => {
    const linked = linesFrom(reading, records(), today, '2026-01-01', { recorded: 400, perDay: 3, linked: 'read' });
    expect([linked.lines.map((l) => l.key), linked.asks]).toEqual([['page-tracker'], []]);
    // Not linked: asked about, and not added.
    const asked = linesFrom(reading, records(), today, '2026-01-01', { recorded: 400, perDay: 3, linked: null });
    expect([asked.lines.map((l) => l.key), asked.asks.map((l) => l.key)]).toEqual([['page-tracker'], ['goal:r']]);
    // No pace in the tracker yet: the goal is the reading.
    expect(linesFrom(reading, records(), today, '2026-01-01', { recorded: 4, perDay: null, linked: 'read' }).lines.map((l) => l.key)).toEqual(['goal:r']);
  });
});

describe('Your Future Self', () => {
  const none: FutureChoices = { all: null, each: {}, out: new Set(), extra: new Set() };
  const found = {
    today,
    lines: [line({ key: 'a', ownRate: 0.5 }), line({ key: 'b', unit: 'minutes', goal: { id: 'g2', title: 'Walk', pillar: 'health' }, counts: [{ series: 'w', title: 'Walk', amount: 30, schedule: { kind: 'daily' } }] }),
      line({ key: 'c', unit: 'hours', goal: { id: 'g3', title: 'Sew', pillar: 'work' } })],
    off: [],
    asks: [line({ key: 'x', goal: { id: 'g4', title: 'Reading', pillar: 'faith' } })],
  };
  const all = (r: ReturnType<typeof futureOf>) => r.pillars.flatMap((p) => p.lines);

  it('is by pillar, each at its own pace or the plan at 80%, with no total across units', () => {
    const r = futureOf(found, addDays(today, 100), none);
    expect(r.pillars.map((p) => p.pillar)).toEqual(['health', 'learning', 'work']);
    expect(all(r).map((l) => [l.line.key, l.projection.basis, l.projection.projected])).toEqual([['b', 'plan', 2400], ['a', 'own', 50], ['c', 'plan', 80]]);
    expect(Object.keys(r).sort()).toEqual(['counted', 'pillars', 'week']);
  });

  it('one rate for all, one goal’s own, one left out, and extra reading only once they say so', () => {
    const r = futureOf(found, addDays(today, 100), { all: 1, each: { a: 0.2 }, out: new Set(['b']), extra: new Set(['x']) });
    expect(all(r).map((l) => [l.line.key, l.projection.rate, l.out])).toEqual([['x', 1, false], ['b', 1, true], ['a', 0.2, false], ['c', 1, false]]);
    expect(r.counted).toBe(3);
    expect(r.week).toEqual({ minutes: 420, of: 1 }); // the hours, without the walk that's left out
  });

  it('the week is only what’s counted in time', () => {
    expect(futureOf(found, today, none).week).toEqual({ minutes: 210 + 420, of: 2 });
    expect(weeklyMinutes([{ unit: 'pages', perWeek: 7 }])).toBeNull();
  });

  it('changes nothing it was given', () => {
    const before = JSON.stringify(found);
    futureOf(found, addDays(today, 400), { ...none, all: 0.3 });
    expect(JSON.stringify(found)).toBe(before);
  });
});

describe('the words', () => {
  it('amounts, days and rates', () => {
    expect([amountWords(292_000, 'naira'), amountWords(1, 'pages'), amountWords(1, 'classes'), amountWords(14.13, 'pages'), aboutWords(426.2, 'ayat'), aboutWords(3.5, 'hours')])
      .toEqual(['₦292,000', '1 page', '1 class', '14.1 pages', '426 ayat', '3.5 hours']);
    expect([keptWords(0.85, true), keptWords(0.8, false), keptWords(1, false), keptWords(0, true)]).toEqual(['17 days in 20', '8 times in 10', 'every time', '0 days in 10']);
    expect([scheduleWords({ kind: 'days', days: [0, 1, 5] }), scheduleWords({ kind: 'perWeek', times: 1 })]).toEqual(['on Mon, Fri and Sun', 'once a week']);
  });
  it('the note is the same for everyone and names no reason', () => expect(BOOKED_NOTE).not.toMatch(/excus|period|sick/i));
});

describe('the calendar', () => {
  it('a leap year, a quarter, chosen weekdays and a booked pause', () => {
    const n = (schedule: Parameters<typeof opportunities>[0], from: string, to: string) => opportunities(schedule, from, to);
    expect(n({ kind: 'daily' }, '2028-01-01', '2028-12-31')).toBe(366);
    expect(project({ amount: 1, schedule: { kind: 'daily' }, start: '2027-01-01', period: { kind: 'quarter' } }, 1)).toMatchObject({ end: '2027-03-31', total: 90 });
    expect(n({ kind: 'days', days: [1, 3, 5] }, '2027-01-04', '2027-01-17')).toBe(6);
    expect(project({ amount: 2, schedule: { kind: 'daily' }, start: '2027-01-01', period: { kind: 'days', count: 30 }, pauses: [{ from: '2027-01-10', to: '2027-01-19' }] }, 1).total).toBe(40);
  });
});
