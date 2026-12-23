import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';

const auth = { signOut: vi.fn(), getSession: vi.fn(async () => ({ data: { session: null } })) };
vi.mock('../../lib/supabase', async (original) => ({ ...(await original<typeof import('../../lib/supabase')>()), supabase: () => ({ auth }) }));
vi.mock('../../lib/pushOff', () => ({ stopPushHere: async () => undefined, stopPushEverywhere: async () => async () => undefined, dropPushHere: async () => undefined, keepPushHere: async () => undefined, doneLeaving: () => undefined }));
const { leavingDone, signOut, signOutEverywhere } = await import('../../lib/auth');
const { SendToSignIn } = await import('./Gate');
const { clearNext, peekNext } = await import('../../app/next');

/** The page someone was on, when the app finds nobody signed in. */
const sentFrom = (page: string) => { render(<MemoryRouter><SendToSignIn from={page} /></MemoryRouter>); return peekNext('nothing kept'); };

beforeEach(() => { clearNext(); leavingDone(); auth.signOut.mockReset().mockResolvedValue({ error: null }); });

it('a session that runs out still brings them back to their page', () => {
  expect(sentFrom('/goals')).toBe('/goals');
});

it('after a sign-out someone chose, the next person here doesn’t open their page', async () => {
  await signOut();
  expect(sentFrom('/you')).toBe('nothing kept');
  await signOutEverywhere();
  expect(sentFrom('/you/delete')).toBe('nothing kept');
});

it('only for that sign-out: once the sign-in page has opened, a session that runs out is kept again', async () => {
  await signOut();
  leavingDone();
  expect(sentFrom('/goals')).toBe('/goals');
});

it('a sign-out that failed isn’t one', async () => {
  auth.signOut.mockResolvedValue({ error: Object.assign(new Error('no'), { status: 500 }) });
  await expect(signOutEverywhere()).rejects.toThrow();
  expect(sentFrom('/goals')).toBe('/goals');
});
