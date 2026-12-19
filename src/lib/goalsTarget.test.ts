// GOAL-REF: save_goal gets each action's daily target when the draft has one, and nothing when it doesn't, so an
// older draft never clears a target.
import { describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn().mockResolvedValue({ data: 'goal-1', error: null, status: 200 }));
vi.mock('./supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('./supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});

describe('GOAL-REF: saving a goal', () => {
  it('GOAL-REF: sends a target only for actions that have one in the draft', async () => {
    const { saveGoal } = await import('./goals');
    await saveGoal('space-1', {
      month: '2027-02-01', pillar: 'faith', title: 'Consistent night prayer', why: '', target_value: 30, target_unit: 'nights',
      actions: [
        { title: 'Pray Qiyaam', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null, must: false, target: '15-20 mins' },
        { title: 'Read before bed', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false },
      ],
    } as Parameters<typeof saveGoal>[1]);
    const actions = (rpc.mock.calls[0]![1] as { p: { actions: Array<Record<string, unknown>> } }).p.actions;
    expect(actions[0]).toMatchObject({ title: 'Pray Qiyaam', target: '15-20 mins' });
    expect(actions[1]).not.toHaveProperty('target');
  });
});
