import { useQuery } from '@tanstack/react-query';
import { clock, isoDate, shortDay, startDay, tomorrowOf } from './goals';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

/**
 * GOAL-WINDOW-OWNER (Muheez, 2 Jan 2027): the group's owner opens goal setting in the middle of a month, for everyone or one
 * member, until a time up to 7 days ahead. While it's open a member changes this month's goals, and it starts tomorrow.
 */
export type GoalOpening = { until: string; month: string; starts: string };
export type OwnerOpening = { id: string; user_id: string | null; first_name: string | null; opened_at: string; until: string };
export const OPEN_DAYS = 7;

/** The member's own: until when it's open for them, or null. The database decides again when they save. */
export function useGoalOpening(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: ['goal-opening', spaceId, userId ?? 'none'],
    enabled: Boolean(userId),
    staleTime: 30_000,
    queryFn: async (): Promise<GoalOpening | null> => {
      const { data, error } = await supabase().rpc('my_goal_opening', { p_space: spaceId });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return null; // a database before it, or after its undo
        throw error;
      }
      return (data as GoalOpening | null) ?? null;
    },
  });
}
/** The day a change to a goal of that month starts while it's open; null when it isn't, whatever an old answer said. */
export function openingStarts(opening: GoalOpening | null | undefined, now: Date, month: string): Date | null {
  if (!opening || opening.month !== month || now.getTime() >= Date.parse(opening.until)) return null;
  // Midnight can pass on the page: never today.
  const starts = opening.starts > isoDate(now) ? new Date(`${opening.starts}T00:00:00`) : tomorrowOf(now);
  return isoDate(starts).slice(0, 7) === month.slice(0, 7) ? starts : null;
}
/** "Thu 14 Jan, 9:00pm", on this phone's clock. */
export const untilWords = (until: string | Date) => {
  const at = new Date(until);
  return `${shortDay(at)}, ${clock(`${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`)}`;
};
export const openLine = (opening: GoalOpening, starts: Date, now: Date) =>
  `Goal setting is open until ${untilWords(opening.until)}. You can change your goals, and your changes start ${startDay(starts, now)}.`;

// The owner's page ------------------------------------------------------------------------

export const openingsKey = (spaceId: string) => ['goal-openings', spaceId] as const;
export function useGoalOpenings(spaceId: string, owner: boolean) {
  return useQuery({
    queryKey: openingsKey(spaceId),
    enabled: owner,
    queryFn: () => rpc<OwnerOpening[]>('goal_setting_openings', { p_space: spaceId }),
  });
}
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
/** Again for the same one moves its end. */
export const openGoalSetting = (spaceId: string, until: Date, userId: string | null) =>
  rpc<string>('open_goal_setting', { p_space: spaceId, p_until: until.toISOString(), p_user: userId });
export const closeGoalSetting = (spaceId: string, userId: string | null) => rpc<null>('close_goal_setting', { p_space: spaceId, p_user: userId });

export const BAD_UNTIL = `Choose a time from now to ${OPEN_DAYS} days ahead.`;
export const untilOk = (until: Date, now: Date) => until > now && until.getTime() <= now.getTime() + OPEN_DAYS * 86_400_000;
export function openingMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('bad_until')) return BAD_UNTIL;
  if (message.includes('not_a_member')) return 'They’re no longer in the group.';
  if (message.includes('not_allowed')) return 'Only the group’s owner can do this.';
  return wentWrong(error);
}
