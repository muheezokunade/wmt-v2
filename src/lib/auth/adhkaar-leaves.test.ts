import { beforeEach, expect, it, vi } from 'vitest';

// ADHKAAR: which adhkaar somebody said is theirs alone, so it goes from this phone when they sign out. Another member's stays.
vi.mock('../supabase', () => ({ supabase: () => ({ rpc: vi.fn(async () => ({ data: 1, error: null })), auth: { signOut: vi.fn(async () => ({ error: null })) } }), isSignInSaved: () => true }));
vi.mock('../pushOff', () => ({ stopPushEverywhere: vi.fn(async () => vi.fn()), stopPushHere: vi.fn(), dropPushHere: vi.fn(), keepPushHere: vi.fn(), doneLeaving: vi.fn() }));
const { signOut, signOutEverywhere } = await import('./session');

beforeEach(() => {
  vi.stubEnv('VITE_ADHKAAR', 'true');
  window.localStorage.clear();
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: 'amina' } }));
  window.localStorage.setItem('wmt.adhkaar.amina', '{"morning":{}}');
  window.localStorage.setItem('wmt.adhkaar.zainab', '{"morning":{}}');
});

it.each([['signOut', signOut], ['signOutEverywhere', signOutEverywhere]])('%s takes the member\'s own place from this phone', async (_, leave) => {
  await leave();
  expect(window.localStorage.getItem('wmt.adhkaar.amina')).toBeNull();
  expect(window.localStorage.getItem('wmt.adhkaar.zainab')).not.toBeNull();
});
