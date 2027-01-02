import { describe, expect, it } from 'vitest';
import cases from './goalSteps.cases.json';
import { canFollow, daysBetween, planDays, plannedTicks, stretches, withAction, withoutAction, type Planned } from './goalPlan';
import { monthEnd } from './goals';

/** [name, could start, [[ref, days of the week, for how many, after, began, days gone]], [[ref, first, last, how many]], target] */
type Case = [string, string, Array<[string, string, number | null, string | null, string?, number?]>, Array<[string, string | null, string | null, number]>, number];
const full = (a: Partial<Planned> & { key: string }): Planned => ({ schedule: 'daily', days: null, run: null, after: null, ...a });
const SPAN = { first: '2027-01-03', end: '2027-01-31' };
const chain = [full({ key: 'a', run: 5 }), full({ key: 'b', run: 10, after: 'a' }), full({ key: 'c', run: 5, after: 'b', schedule: 'weekdays' }), full({ key: 'd' })];

describe('GOAL-STEPS: the days each action falls on', () => {
  // The database is tested against the same table.
  for (const [name, first, actions, dates, target] of cases as unknown as Case[]) {
    it(name, () => {
      const on = (day: string) => `2027-${day}`;
      const plan = planDays(actions.map(([key, days, run, after, began, gone]) => full({
        key, run, after, ...(days === '0123456' ? {} : days === '12345' ? { schedule: 'weekdays' } : { schedule: 'days', days: [...days].map(Number) }),
        ...(began ? { began: { day: on(began), gone: gone! } } : {}),
      })), { first: on(first), end: monthEnd(`2027-${first.slice(0, 2)}-01`) });
      expect([...plan].map(([key, p]) => [key, p.days[0]?.slice(5) ?? null, p.days.at(-1)?.slice(5) ?? null, p.count]).sort()).toEqual([...dates].sort());
      expect(plannedTicks(plan)).toBe(target);
    });
  }

  it('cut short by the month is said; 29 February counts; no day chosen, after an endless one, or after each other, has no days', () => {
    const of = (list: Array<Partial<Planned> & { key: string }>, span = SPAN) => [...planDays(list.map(full), span).values()].map((p) => [p.count, p.short]);
    expect(of([{ key: 'a', run: 5 }, { key: 'b', run: 40 }])).toEqual([[5, false], [29, true]]);
    expect(of([{ key: 'a', run: 1 }, { key: 'b', after: 'a' }], { first: '2028-02-28', end: '2028-02-29' })).toEqual([[1, false], [1, false]]);
    expect(of([{ key: 'a', schedule: 'days', days: [], run: 2 }])).toEqual([[0, true]]);
    expect(of([{ key: 'a' }, { key: 'b', run: 1, after: 'a' }, { key: 'c', run: 1, after: 'd' }, { key: 'd', run: 1, after: 'c' }])).toEqual([[29, false], [0, true], [0, true], [0, true]]);
  });

  it('the target is every tick in the plan', () => {
    expect(plannedTicks(planDays(chain, SPAN))).toBe(5 + 10 + 5 + 29);
  });

  it('an action can follow one that ends and doesn’t wait for it', () => {
    const to = (key: string) => canFollow(chain, key).map((a) => a.key);
    expect(to('a')).toEqual([]);
    expect(to('b')).toEqual(['a']);
    expect(to('c')).toEqual(['a', 'b']);
    expect(to('d')).toEqual(['a', 'b', 'c']);
    expect(to('new')).toEqual(['a', 'b', 'c']);
    expect(canFollow([full({ key: 'x', run: 1, after: 'y' }), full({ key: 'y', run: 1, after: 'x' })], 'z')).toHaveLength(2); // and never hangs
  });

  it('removed, or given all month, what followed it follows what it followed', () => {
    const after = (list: Planned[]) => Object.fromEntries(list.map((a) => [a.key, a.after]));
    expect(after(withoutAction(chain, 'b'))).toEqual({ a: null, c: 'a', d: null });
    expect(after(withoutAction(chain, 'a'))).toEqual({ b: null, c: 'b', d: null });
    expect(after(withAction(chain, { ...chain[1]!, run: null }))).toEqual({ a: null, b: 'a', c: 'a', d: null });
    expect(after(withAction(chain, full({ key: 'e', run: 2, after: 'c' })))).toEqual({ a: null, b: 'a', c: 'b', d: null, e: 'c' });
  });

  it('a longer first action moves what follows', () => {
    const plan = planDays(withAction(chain, { ...chain[0]!, run: 7 }), SPAN);
    expect(plan.get('b')!.days[0]).toBe('2027-01-10');
    expect(plan.get('c')!.days[0]).toBe('2027-01-20');
  });

  it('days next to each other are one bar', () => {
    expect(stretches(['2027-01-04', '2027-01-05', '2027-01-08', '2027-02-01'])).toEqual([['2027-01-04', '2027-01-05'], ['2027-01-08', '2027-01-08'], ['2027-02-01', '2027-02-01']]);
    expect(daysBetween('2027-01-30', '2027-02-02')).toBe(3);
  });
});
