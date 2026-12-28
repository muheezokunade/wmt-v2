import { useQuery } from '@tanstack/react-query';
import { peopleOrNone } from './people';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

/** Leave and grace (D-06, 07 C6): leave days, pardons, comeback mode, pause, support plan. */

async function rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

import { graceKey } from './graceKey';

export { graceKey };

export type Grace = {
  leave: { this_month: number; next_month: number };
  bookedLeave: Array<{ day: string }>;
  pause: { start_day: string; end_day: string } | null;
  support: { mentor: string | null } | null;
  recent: Array<{ day: string; status: string }>;
  /** Notes my buddy sent me for a missed day: the item that plays each, by day. */
  buddyNotes?: Array<{ id: string; day: string }>;
  pardonable: Array<{ member_id: string; first_name: string | null; day: string }>;
  toReview: Array<{ id: string; member_name: string | null; buddy_name: string | null; day: string; yes: number; no: number; panel: number; my_vote: boolean | null }>;
  /** PARDON-NO-PANEL: whether a pardon can be asked for (three can vote). Null on a database without it: as before. */
  panelReady?: boolean | null;
};

export function useGrace(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: graceKey(spaceId),
    enabled: Boolean(userId),
    queryFn: async (): Promise<Grace> => {
      const db = supabase();
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      const [leave, booked, pauses, support, recent, pardonable, toReview, notes, panel] = await Promise.all([
        rpc<Grace['leave']>('my_leave', { p_space: spaceId }),
        db.from('leave_days').select('day').eq('space_id', spaceId).eq('user_id', userId as string).eq('status', 'booked').gte('day', today).order('day'),
        db.from('pauses').select('start_day, end_day').eq('space_id', spaceId).eq('user_id', userId as string).is('cancelled_at', null).gte('end_day', today).order('start_day').limit(1),
        db.from('support_plans').select('mentor_id').eq('space_id', spaceId).eq('user_id', userId as string).is('ended_on', null).limit(1),
        db.from('day_results').select('day, status').eq('space_id', spaceId).eq('user_id', userId as string).gte('day', since)
          .in('status', ['missed', 'pardoned', 'leave', 'paused']).order('day', { ascending: false }).limit(10),
        rpc<Grace['pardonable']>('pardonable_days', { p_space: spaceId }),
        rpc<Grace['toReview']>('pardons_to_review', { p_space: spaceId }),
        db.from('miss_items').select('id, day').eq('space_id', spaceId).eq('member_id', userId as string).eq('kind', 'buddy_note')
          .in('status', ['submitted', 'confirmed']).gte('day', since),
        // PARDON-NO-PANEL (Reviewer, #830 27 Dec c663): only whether there are enough on the panel, never who.
        db.rpc('pardon_panel_ready', { p_space: spaceId }),
      ]);
      let mentor: string | null = null;
      const plan = support.data?.[0] as { mentor_id: string | null } | undefined;
      if (plan?.mentor_id) {
        mentor = (await peopleOrNone([plan.mentor_id])).get(plan.mentor_id)?.first_name ?? null;
      }
      return {
        leave: leave ?? { this_month: 0, next_month: 0 },
        bookedLeave: (booked.data ?? []) as Grace['bookedLeave'],
        pause: ((pauses.data ?? [])[0] as Grace['pause']) ?? null,
        support: plan ? { mentor } : null,
        recent: (recent.data ?? []) as Grace['recent'],
        pardonable: pardonable ?? [],
        toReview: toReview ?? [],
        buddyNotes: (notes.data ?? []) as Array<{ id: string; day: string }>,
        panelReady: panel.error ? null : ((panel.data as boolean | null) ?? null),
      };
    },
  });
}

/** Only the leave days left this month, for the row on You. Under graceKey, so booking or cancelling refreshes it. */
export function useLeaveLeft(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: [...graceKey(spaceId), 'left', userId ?? 'none'],
    enabled: Boolean(userId),
    queryFn: async () => (await rpc<Grace['leave'] | null>('my_leave', { p_space: spaceId }))?.this_month ?? 0,
  });
}

export const bookLeave = (spaceId: string, day: string) => rpc<number>('book_leave', { p_space: spaceId, p_day: day });
export const cancelLeave = (spaceId: string, day: string) => rpc('cancel_leave', { p_space: spaceId, p_day: day });
export const requestPardon = (spaceId: string, memberId: string, day: string) =>
  rpc<string>('request_pardon', { p_space: spaceId, p_member: memberId, p_day: day });
export const votePardon = (requestId: string, yes: boolean) => rpc<string>('vote_pardon', { p_request: requestId, p_yes: yes });
export const startComeback = (spaceId: string, taskIds: string[]) => rpc<string>('start_comeback', { p_space: spaceId, p_task_ids: taskIds });

const FAILURES: Record<string, string> = {
  book_ahead: 'Leave is booked at least a day ahead.',
  too_far: 'Leave can be booked for this month or next.',
  already_free: "That's already a free day.",
  already_booked: "You've already booked that day.",
  paused_day: 'You’re paused that day, so you don’t need a leave day.',
  no_leave_left: 'No leave days left for that month.',
  day_started: 'That day has started, so it can’t be cancelled.',
  own_pardon: 'Only your buddy can ask for a pardon for you.',
  not_the_buddy: 'Only their buddy can stand in.',
  pardons_off: 'Pardons are off in this group.',
  not_missed: 'That day isn’t a missed day.',
  too_late: 'A pardon can be asked within 7 days of the missed day.',
  panel_too_small: 'There’s no pardon panel yet. Ask an admin.',
  not_enough_coins: 'You need 10 coins to stand in.',
  already_requested: 'A pardon has already been asked for that day.',
  own_buddy: 'You can’t vote on your own buddy’s day.',
  decided: 'That pardon has already been decided.',
  one_to_three: 'Choose 1 to 3 actions to focus on.',
  already_in_comeback: 'You’re already in comeback mode.',
};
export function graceMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}
