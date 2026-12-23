// NOT-TWICE (Claude 7, 23 Dec): a save whose answer was lost, tapped again, is not saved twice.
import { beforeEach, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error: { message: string } | null; status: number };
const LOST: Answer = { error: { message: 'TypeError: Failed to fetch' }, status: 0 };
const REFUSED: Answer = { error: { message: 'too_many' }, status: 400 };
const OK: Answer = { data: 'new-id', error: null, status: 200 };
const rpc = vi.fn<(name: string, args: unknown) => Promise<Answer>>();
let there: Answer;
let asked: string[];
const from = () => {
  const q: Record<string, unknown> = {};
  for (const f of ['select', 'eq', 'is', 'gt']) q[f] = (...a: unknown[]) => { asked.push([f, ...a].join(' ')); return q; };
  q.limit = () => Promise.resolve(there);
  return q;
};
vi.mock('./supabase', () => ({ isSupabaseConfigured: true, supabase: () => ({ rpc, from }) }));

let goals: typeof import('./goals');
let family: typeof import('./familySpace');
beforeEach(async () => {
  vi.resetModules();
  rpc.mockReset().mockResolvedValue(OK);
  there = { data: [], error: null, status: 200 };
  asked = [];
  goals = await import('./goals');
  family = await import('./familySpace');
});

const GOAL = { month: '2027-02-01', pillar: 'health' as const, title: 'Walk every day', why: '', target_value: 30, target_unit: 'walks', actions: [] };
const THREAD = { familyId: 'f1', me: 'u1', newest: '2027-02-03T08:00:00Z' };

it('a goal saved without an answer is found, not saved again', async () => {
  rpc.mockResolvedValueOnce(LOST);
  await expect(goals.saveGoal('s1', GOAL, 'u1')).rejects.toThrow('network');
  expect(asked).toEqual([]);
  there = { data: [{ id: 'first' }], error: null, status: 200 };
  expect(await goals.saveGoal('s1', GOAL, 'u1')).toBe('first');
  expect(rpc).toHaveBeenCalledTimes(1);
  // Only theirs: a family can see each other's goals.
  expect(asked).toContain('eq owner_id u1');
});

it('a goal that never arrived is saved by the next tap, and with still no line nothing is sent', async () => {
  rpc.mockResolvedValueOnce(LOST);
  await expect(goals.saveGoal('s1', GOAL, 'u1')).rejects.toThrow('network');
  there = LOST;
  await expect(goals.saveGoal('s1', GOAL, 'u1')).rejects.toThrow('network');
  expect(rpc).toHaveBeenCalledTimes(1);
  there = { data: [], error: null, status: 200 };
  expect(await goals.saveGoal('s1', GOAL, 'u1')).toBe('new-id');
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('a goal we refused, or a different one, is saved without looking', async () => {
  rpc.mockResolvedValueOnce(REFUSED).mockResolvedValueOnce(OK).mockResolvedValueOnce(LOST);
  await expect(goals.saveGoal('s1', GOAL, 'u1')).rejects.toThrow('invalid');
  await goals.saveGoal('s1', GOAL, 'u1');
  await expect(goals.saveGoal('s1', GOAL, 'u1')).rejects.toThrow('network');
  await goals.saveGoal('s1', { ...GOAL, title: 'Read' }, 'u1');
  expect(asked).toEqual([]);
});

it('a family message is looked for only among those newer than the thread was', async () => {
  rpc.mockResolvedValueOnce(LOST);
  await expect(family.postFamilyMessage('s1', 'Salaam ', THREAD)).rejects.toThrow('Failed to fetch');
  there = { data: [{ id: 'm1' }], error: null, status: 200 };
  // The thread has loaded it by now, so its newest is the message itself.
  await family.postFamilyMessage('s1', 'Salaam ', { ...THREAD, newest: '2027-02-04T08:00:00Z' });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(asked).toEqual(expect.arrayContaining(['eq author_id u1', 'eq body Salaam', 'gt created_at 2027-02-03T08:00:00Z']));
  // The same words another time are a new message.
  await family.postFamilyMessage('s1', 'Salaam ', THREAD);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('a voice note is looked for by its recording', async () => {
  rpc.mockResolvedValueOnce(LOST);
  await expect(family.postFamilyVoice('s1', 'file-1')).rejects.toThrow('Failed to fetch');
  there = { data: [{ id: 'v1' }], error: null, status: 200 };
  await family.postFamilyVoice('s1', 'file-1');
  expect(rpc).toHaveBeenCalledTimes(1);
  await family.postFamilyVoice('s1', 'file-1');
  expect(rpc).toHaveBeenCalledTimes(2);
});
