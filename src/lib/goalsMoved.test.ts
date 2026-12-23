// MOVED-ACTIONS (Reviewer, #27, 23 Dec): the move gave a moved member's December actions an end date of 31 December,
// and Goals and Edit goal kept only actions with no end date, so a moved goal said "This goal has no actions".
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ goals: [] as unknown[], tasks: [] as unknown[], excused: [] as string[], rpc: vi.fn() }));
vi.mock('./supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('./supabase')>();
  // Each query chain resolves to its table's rows, whatever filters were asked for.
  const chain = (rows: () => unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'is', 'in', 'order']) q[k] = () => q;
    q.then = (done: (r: unknown) => unknown) => done({ data: rows(), error: null });
    return q;
  };
  return {
    ...real,
    supabase: () => ({
      from: (table: string) => chain(() => (table === 'goals' ? db.goals : db.tasks)),
      rpc: (name: string, args: unknown) => {
        if (name === 'my_excused_actions') return Promise.resolve({ data: db.excused, error: null });
        return db.rpc(name, args);
      },
    }),
  };
});

const task = (id: string, series: string, from: string, to: string | null, extra: Record<string, unknown> = {}) => ({
  id, goal_id: 'g1', series_id: series, title: id, schedule: 'daily', days: null, anchor: 'any_time', at_time: null,
  must: false, amount: 1, target: null, effective_from: from, effective_to: to, ...extra,
});

describe('MOVED-ACTIONS: which actions a goal shows', () => {
  it('monthEnd gives the last day of the month', async () => {
    const { monthEnd } = await import('./goals');
    expect(monthEnd('2026-12-01')).toBe('2026-12-31');
    expect(monthEnd('2028-02-01')).toBe('2028-02-29');
    expect(monthEnd('2027-04-01')).toBe('2027-04-30');
  });

  it('shows an action that ends on the month\'s last day (a moved member\'s December)', async () => {
    const { monthActions } = await import('./goals');
    const rows = [task('moved', 's1', '2026-12-15', '2026-12-31'), task('open', 's2', '2026-12-01', null)];
    expect(monthActions(rows, 'g1', '2026-12-01').map((t) => t.id)).toEqual(['moved', 'open']);
  });

  it('hides an action replaced or deleted mid-month, and shows the replacement once', async () => {
    const { monthActions } = await import('./goals');
    const rows = [
      task('old', 's1', '2026-12-01', '2026-12-20'),
      task('new', 's1', '2026-12-21', null),
      task('deleted', 's2', '2026-12-01', '2026-12-20'),
      task('ends-30th', 's3', '2026-12-01', '2026-12-30'),
      task('other-goal', 's4', '2026-12-01', null, { goal_id: 'g2' }),
    ];
    expect(monthActions(rows, 'g1', '2026-12-01').map((t) => t.id)).toEqual(['new']);
  });

  it('keeps only the newest version of a series when two would pass', async () => {
    const { monthActions } = await import('./goals');
    const rows = [task('moved', 's1', '2026-12-15', '2026-12-31'), task('later', 's1', '2026-12-24', null)];
    expect(monthActions(rows, 'g1', '2026-12-01').map((t) => t.id)).toEqual(['later']);
  });
});

describe('MOVED-ACTIONS: a moved goal in Goals and Edit goal', () => {
  beforeEach(() => {
    db.goals = [{ id: 'g1', month: '2026-12-01', pillar: 'faith', title: 'Closer to the Quran', why: null, target_value: 29, target_unit: 'actions', position: 0, dropped_from: null }];
    db.tasks = [
      task('recite', 's1', '2026-12-15', '2026-12-31', { must: true }),
      task('listen', 's2', '2026-12-15', '2026-12-31'),
      task('added', 's3', '2026-12-24', null),
    ];
    db.excused = ['added'];
    db.rpc.mockReset().mockResolvedValue({ data: 'g1', error: null, status: 200 });
  });

  it('loads every action, and leaves the excused mark unknown only where the database can\'t say', async () => {
    const { fetchGoals } = await import('./goals');
    const [goal] = await fetchGoals('space-1', 'user-1', '2026-12-01');
    expect(goal!.actions.map((a) => [a.id, a.excused])).toEqual([['recite', undefined], ['listen', undefined], ['added', true]]);
  });

  it('saving it sends each action once, by its id, and never sends "off" for a mark it doesn\'t know', async () => {
    const { fetchGoals, saveGoal } = await import('./goals');
    const [goal] = await fetchGoals('space-1', 'user-1', '2026-12-01');
    await saveGoal('space-1', { ...goal!, actions: goal!.actions.map((a) => ({ ...a })) });
    const sent = (db.rpc.mock.calls.find(([name]) => name === 'save_goal')![1] as { p: { actions: Array<Record<string, unknown>> } }).p.actions;
    expect(sent.map((a) => a.id)).toEqual(['recite', 'listen', 'added']);
    expect(sent[0]).not.toHaveProperty('excused');
    expect(sent[1]).not.toHaveProperty('excused');
    expect(sent[2]).toMatchObject({ excused: true });
  });
});
