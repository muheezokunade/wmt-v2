import { beforeEach, expect, it, vi } from 'vitest';
import { rememberPlace, rememberedPlace } from '../prayerPlaceMemory';

// PRAYER-STILL (Reviewer, #830 27 Dec 15:21): the place a member last used goes when they sign out, here or everywhere, so
// the next person on a shared phone never has their Today put in order by it. Another member's stays theirs.
vi.mock('../supabase', () => ({ supabase: () => ({ rpc: vi.fn(async () => ({ data: 1, error: null })), auth: { signOut: vi.fn(async () => ({ error: null })) } }), isSignInSaved: () => true }));
vi.mock('../pushOff', () => ({ stopPushEverywhere: vi.fn(async () => vi.fn()), stopPushHere: vi.fn(), dropPushHere: vi.fn(), keepPushHere: vi.fn(), doneLeaving: vi.fn() }));
const { signOut, signOutEverywhere } = await import('./session');

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: 'amina' } }));
  rememberPlace('amina', '@6.45,3.39|3');
  rememberPlace('zainab', '@9.00,7.00|3');
});

it.each([['signOut', signOut], ['signOutEverywhere', signOutEverywhere]])('%s forgets the member\'s place on this phone', async (_, leave) => {
  await leave();
  expect(rememberedPlace('amina')).toBeNull();
  expect(rememberedPlace('zainab')).toBe('@9.00,7.00|3');
});
