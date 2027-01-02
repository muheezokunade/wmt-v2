import { describe, expect, it } from 'vitest';
import { goalPercent, type GoalDraft } from './goals';
import { backToWhole, halfTyped, inHalves } from './halves';

const action = (amount?: number) => ({ title: 'Memorise', schedule: 'daily' as const, days: null, anchor: 'any_time' as const, at_time: null, must: false, ...(amount ? { amount } : {}) });
const goal = (over: Partial<GoalDraft> = {}): GoalDraft => ({ month: '2027-01-01', pillar: 'faith', title: 'Memorise', why: '', target_value: 15, target_unit: 'Pages', actions: [action()], ...over });

describe('HALVES: a half is one of a goal counted in halves', () => {
  it('says the same goal in halves, so every percentage stays what it was', () => {
    const next = inHalves(goal({ actions: [action(), action(2), action()] }), 0, 0.5)!;
    expect(next).toMatchObject({ target_value: 30, target_unit: 'half pages' });
    expect(next.actions.map((a) => a.amount)).toEqual([1, 4, 2]);
    // Half a page for 30 days is the 15 pages, exactly.
    expect(goalPercent(30 * next.actions[0]!.amount!, next.target_value)).toBe(100);
    expect(goalPercent(24 * next.actions[0]!.amount!, next.target_value)).toBe(80);
    expect(inHalves(goal(), 0, 2.5)!.actions[0]!.amount).toBe(5);
  });
  it('isn’t offered with nothing to count, in a goal already in halves, or past what can be saved', () => {
    for (const over of [{ target_unit: ' ' }, { target_unit: 'half pages' }, { target_unit: 'prayers on time' }, { target_unit: 'x'.repeat(36) }, { target_value: 60_000_000 }, { actions: [action(), action(600_000)] }]) expect(inHalves(goal(over), 0, 0.5)).toBeNull();
    expect(inHalves(goal({ target_unit: 'KM' }), 0, 0.5)!.target_unit).toBe('half KM');
    expect(inHalves(goal({ target_unit: 'Qur’an pages' }), 0, 0.5)!.target_unit).toBe('half Qur’an pages');
  });
  it('goes back to whole ones when the goal locked before the switch was saved', () => {
    expect([1, 2, 4, undefined].map((n) => backToWhole(n, 'half pages', 'Pages'))).toEqual([0, 1, 2, 0]);
    expect(backToWhole(3, 'Pages', 'Pages')).toBe(3);
    expect(backToWhole(3, 'half pages', 'half pages')).toBe(3);
    expect(backToWhole(undefined, 'Pages', 'Pages')).toBeUndefined();
  });
  it('knows a half from anything else typed', () => {
    expect(['0.5', '.5', '2.50', '1,000.5'].map(halfTyped)).toEqual([0.5, 0.5, 2.5, 1000.5]);
    expect(['', '1', '0.', '0.25', '0.55', '1.5.5'].map(halfTyped)).toEqual([null, null, null, null, null, null]);
  });
});
