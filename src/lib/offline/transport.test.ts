import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toServer } from './transport';
import type { Send } from './types';

const rpc = vi.fn();
const headers = vi.fn();
let result: { data?: unknown; error: { message: string } | null; status: number };
vi.mock('../supabase', () => ({
  supabase: () => ({
    rpc: (...args: unknown[]) => {
      rpc(...args);
      const call = { setHeader: (...h: unknown[]) => (headers(...h), call), abortSignal: () => Promise.resolve(result) };
      return call;
    },
  }),
}));
const currentUser = vi.fn();
vi.mock('../auth/session', () => ({ currentUser: () => currentUser() as unknown }));

const tick: Send = { kind: 'tick', id: 'm1', spaceId: 's', day: '2027-03-10', madeAt: Date.parse('2027-03-10T08:00:00Z'), attempts: 0, taskId: 'a', done: true };
const go = (send = tick, member = 'amina') => toServer(member, send, new AbortController().signal);
const signIn = (id: string, seconds = 3600) => localStorage.setItem('wmt-auth', JSON.stringify({ access_token: `token-${id}`, refresh_token: 'r', expires_at: Date.now() / 1000 + seconds, user: { id } }));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  result = { data: 3, error: null, status: 200 };
});

describe('OFFLINE-1: to the server', () => {
  it('sends a tick as today, with the sign-in of the member it belongs to', async () => {
    signIn('amina');
    expect(await go()).toEqual({ status: 'sent', answer: 3 });
    expect(rpc).toHaveBeenCalledWith('set_task_done', { p_task: 'a', p_day: '2027-03-10', p_done: true, p_mutation: 'm1', p_ticked_at: '2027-03-10T08:00:00.000Z' });
    expect(headers).toHaveBeenCalledWith('Authorization', 'Bearer token-amina');
  });

  it('never sends one member’s work as another', async () => {
    signIn('zaynab');
    expect(await go()).toEqual({ status: 'signed-out' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('nobody signed in stops; a sign-in that can’t be refreshed yet waits', async () => {
    expect(await go()).toEqual({ status: 'signed-out' });
    signIn('amina', -10);
    expect(await go()).toEqual({ status: 'offline' });
    expect(currentUser).toHaveBeenCalledTimes(2);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['day_locked', 400, { status: 'refused', reason: 'day_locked' }],
    ['TypeError: Failed to fetch', 0, { status: 'offline' }],
    ['upstream', 503, { status: 'offline' }],
    ['slow down', 429, { status: 'offline' }],
    ['JWT expired', 401, { status: 'signed-out' }],
    ['not_signed_in', 403, { status: 'signed-out' }],
    ['deadlock detected', 500, { status: 'unsure', message: 'deadlock detected' }],
    // An entry's word, not a tick's: not known to be final, so the tick waits.
    ['wrong_file', 400, { status: 'unsure', message: 'wrong_file' }],
  ])('%s (%i)', async (message, status, outcome) => {
    signIn('amina');
    result = { error: { message }, status };
    expect(await go()).toEqual(outcome);
  });
});
