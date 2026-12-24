// TRUE-WORDS (Reviewer, #830, 24 Dec): a goal that couldn't be saved says why. Only the database turning down what was
// typed is "invalid"; a fault on our side or a sign-in that has run out says so instead of blaming the goal.
import { describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('./supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});

const draft = {
  month: '2027-02-01', pillar: 'faith', title: 'Consistent night prayer', why: '', target_value: 30, target_unit: 'nights',
  actions: [{ title: 'Pray Qiyaam', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null, must: false }],
};

async function reasonFor(error: { message: string; code?: string }, status: number): Promise<string> {
  const { saveGoal, GoalError } = await import('./goals');
  rpc.mockResolvedValueOnce({ data: null, error, status });
  try {
    await saveGoal('space-1', draft as Parameters<typeof saveGoal>[1]);
  } catch (err) {
    return err instanceof GoalError ? err.reason : 'not a GoalError';
  }
  return 'saved';
}

describe('TRUE-WORDS: why a goal was not saved', () => {
  it('a fault on our side is ours, not the goal’s', async () => {
    expect(await reasonFor({ message: 'upstream request timeout' }, 504)).toBe('server');
    expect(await reasonFor({ message: 'canceling statement due to statement timeout', code: '57014' }, 500)).toBe('server');
    expect(await reasonFor({ message: 'Could not find the function public.save_goal', code: 'PGRST202' }, 404)).toBe('server');
  });

  it('a sign-in that has run out says so', async () => {
    expect(await reasonFor({ message: 'JWT expired', code: 'PGRST301' }, 401)).toBe('not_signed_in');
  });

  it('only what the database turns down is "invalid", and the reasons it names keep their own words', async () => {
    expect(await reasonFor({ message: 'new row violates check constraint "goals_target_value_check"', code: '23514' }, 400)).toBe('invalid');
    expect(await reasonFor({ message: 'invalid input syntax for type integer', code: '22P02' }, 400)).toBe('invalid');
    expect(await reasonFor({ message: 'needs_an_action', code: 'P0001' }, 400)).toBe('needs_an_action');
    expect(await reasonFor({ message: 'Failed to fetch' }, 0)).toBe('network');
  });
});
