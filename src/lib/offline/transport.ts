import { currentUser } from '../auth/session';
import { savedAccess, signedInHere } from '../auth/storage';
import { supabase } from '../supabase';
import type { Outcome, RefusedReason, Transport } from './types';

/** What the database refuses for good, as in ticks.ts and journal.ts. Anything else waits. */
const TICK: RefusedReason[] = ['day_locked', 'day_not_started', 'task_not_on_day', 'not_allowed', 'ticking_blocked', 'space_paused'];
const ENTRY: RefusedReason[] = ['day_out_of_range', 'wrong_file', 'not_allowed'];

/** Sends one change with the two functions the app already uses: set_task_done (D-03) and save_journal_entry (D-04). */
export const toServer: Transport = async (memberId, send, signal) => {
  let access = savedAccess();
  if (!access) {
    // Too old to use: this has the client refresh it.
    await currentUser();
    access = savedAccess();
  }
  if (!access) return { status: signedInHere() ? 'offline' : 'signed-out' };
  if (access.userId !== memberId) return { status: 'signed-out' };

  const call =
    send.kind === 'tick'
      ? supabase().rpc('set_task_done', { p_task: send.taskId, p_day: send.day, p_done: send.done, p_mutation: send.id, p_ticked_at: new Date(send.madeAt).toISOString() })
      : supabase().rpc('save_journal_entry', { p: send.entry });
  // Goes as the member it was checked for, even if someone else signs in this very moment.
  const { data, error, status } = await call.setHeader('Authorization', `Bearer ${access.token}`).abortSignal(signal);
  return error ? why(error, status, send.kind === 'tick' ? TICK : ENTRY) : { status: 'sent', answer: data };
};

function why(error: { message: string; code?: string }, status: number, refusals: RefusedReason[]): Outcome {
  if (status === 401 || /not_signed_in|JWT/i.test(error.message)) return { status: 'signed-out' };
  const reason = refusals.find((r) => error.message.includes(r));
  if (reason) return { status: 'refused', reason };
  // No answer at all, too many requests, or something in between that couldn't reach the database.
  if (!status || status === 429 || (status >= 502 && status <= 504)) return { status: 'offline' };
  return { status: 'unsure', message: error.message };
}
