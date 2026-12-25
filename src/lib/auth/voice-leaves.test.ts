import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// TEN-MINUTES (#830, 24 Dec): a voice note kept on this phone goes when they sign out, here or everywhere, so the next
// person on the phone can't hear it or send it as theirs.
const signOutOfSupabase = vi.fn(async () => ({ error: null }));
vi.mock('../supabase', () => ({ supabase: () => ({ rpc: vi.fn(async () => ({ data: 1, error: null })), auth: { signOut: signOutOfSupabase } }), isSignInSaved: () => true }));
vi.mock('../pushOff', () => ({ stopPushEverywhere: vi.fn(async () => vi.fn()), stopPushHere: vi.fn(), dropPushHere: vi.fn(), keepPushHere: vi.fn(), doneLeaving: vi.fn() }));
const { signOut, signOutEverywhere } = await import('./session');

const deleted: string[] = [];
const real = globalThis.indexedDB;
beforeEach(() => {
  deleted.length = 0;
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: 'amina' } }));
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { deleteDatabase: (name: string) => { deleted.push(name); return {}; } } });
});
afterEach(() => { Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: real }); });

it.each([['signOut', signOut], ['signOutEverywhere', signOutEverywhere]])('%s takes the kept voice notes off this phone', async (_, leave) => {
  await leave();
  expect(deleted).toContain('wmt-voice');
});

it('a phone that keeps nothing (no IndexedDB) still signs out', async () => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  await expect(signOut()).resolves.toBeUndefined();
  expect(signOutOfSupabase).toHaveBeenCalled();
});
