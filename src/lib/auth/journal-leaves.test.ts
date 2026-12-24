import { beforeEach, expect, it, vi } from 'vitest';

// JOURNAL-OWNER (#27, 22 Dec): signing out gives an entry that hasn't been sent one more try, while the sign-in can
// still send it. On a shared phone ("Stay signed in" off) the member's draft goes too.
const calls: string[] = [];
const rpc = vi.fn();
const signOutOfSupabase = vi.fn();
vi.mock('../supabase', () => ({ supabase: () => ({ rpc, auth: { signOut: signOutOfSupabase } }), isSignInSaved: () => true }));
vi.mock('../pushOff', () => ({ stopPushEverywhere: vi.fn(async () => vi.fn()), stopPushHere: vi.fn(), dropPushHere: vi.fn(), keepPushHere: vi.fn(), doneLeaving: vi.fn() }));
const { signOut, signOutEverywhere } = await import('./session');
const { loadDraft, pendingEntries, queueEntry, saveDraft } = await import('../journalQueue');
const { goalDraftKey, keepGoalDraft, keptNewGoal } = await import('../goalDrafts');

const DAY = '2027-03-10';
function start(stay: boolean) {
  if (!stay) window.sessionStorage.setItem('wmt.session_only', '1');
  (stay ? window.localStorage : window.sessionStorage).setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: 'amina' } }));
  queueEntry('amina', { space_id: 's', day: '2027-03-09', mood: 4, gratitude: '', reflection: 'Waiting', prompt: 'p', share_with: [] });
  saveDraft('amina', { day: DAY, reflection: 'Half written' });
  saveDraft('maryam', { day: DAY, reflection: 'Hers' });
}
beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  calls.length = 0;
  rpc.mockReset().mockImplementation(async () => { calls.push('save'); return { data: 1, error: null }; });
  signOutOfSupabase.mockReset().mockImplementation(async () => { calls.push('sign out'); return { error: null }; });
});

it.each([['signOut', signOut], ['signOutEverywhere', signOutEverywhere]])('%s, stay signed in on: sends first, and the draft waits for them', async (_, leave) => {
  start(true);
  await leave();
  expect(calls).toEqual(['save', 'sign out']);
  expect(pendingEntries('amina')).toHaveLength(0);
  expect(loadDraft('amina', DAY)?.reflection).toBe('Half written');
});

it.each([['signOut', signOut], ['signOutEverywhere', signOutEverywhere]])('%s, stay signed in off: sends first, and only their own draft goes', async (_, leave) => {
  start(false);
  await leave();
  expect(calls).toEqual(['save', 'sign out']);
  expect(loadDraft('amina', DAY)).toBeNull();
  expect(loadDraft('maryam', DAY)?.reflection).toBe('Hers');
});

it('an entry that can’t be sent stays, on a shared phone too', async () => {
  start(false);
  rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
  await signOut();
  expect(signOutOfSupabase).toHaveBeenCalledTimes(1);
  expect(pendingEntries('amina')).toHaveLength(1);
});

it('signing out everywhere fails: nobody is signed out, so the draft stays', async () => {
  start(false);
  signOutOfSupabase.mockResolvedValue({ error: Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 }) });
  await expect(signOutEverywhere()).rejects.toThrow();
  expect(loadDraft('amina', DAY)?.reflection).toBe('Half written');
});

// KEEP-GOAL: a goal they hadn't saved goes when they sign out, on any phone; nobody else's does.
it.each([['signOut', signOut], ['signOutEverywhere', signOutEverywhere]])('%s: their half-written goal goes, and only theirs', async (_, leave) => {
  start(true);
  const goal = { month: '2027-03-01', pillar: 'faith' as const, title: 'Half', why: '', target_value: 0, target_unit: '', actions: [] };
  for (const who of ['amina', 'maryam']) keepGoalDraft(goalDraftKey(who, 's', 'new'), goal);
  await leave();
  expect(keptNewGoal(goalDraftKey('amina', 's', 'new'), goal.month)).toBeNull();
  expect(keptNewGoal(goalDraftKey('maryam', 's', 'new'), goal.month)?.title).toBe('Half');
});
