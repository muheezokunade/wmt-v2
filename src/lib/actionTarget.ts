import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * GOAL-REF: an action's daily target ("15-20 mins"), as the old app showed it under each action. It only describes
 * the action: nothing scores it. Today shows it under the action's name; the action editor edits it, any day of the
 * month (database: set_action_target, from today, today's version and any later one).
 */

export const TARGET_MAX = 60;

/** Trimmed, spaces collapsed, at most 60 characters; empty as none (the database does the same). */
export function cleanTarget(raw: string | null | undefined): string | null {
  const t = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, TARGET_MAX);
  return t ? t : null;
}

export const taskTargetsKey = (ids: string[]) => ['task-targets', [...ids].sort().join(',')] as const;

/** Today's actions' targets, by action id. Her own actions only (RLS). */
export function useTaskTargets(ids: string[]) {
  return useQuery({
    queryKey: taskTargetsKey(ids),
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().from('tasks').select('id, target').in('id', ids).not('target', 'is', null);
      if (error) throw error;
      return new Map(((data ?? []) as Array<{ id: string; target: string }>).map((r) => [r.id, r.target]));
    },
  });
}

export async function setActionTarget(taskId: string, target: string | null): Promise<string | null> {
  const { data, error } = await supabase().rpc('set_action_target', { p_task: taskId, p_target: cleanTarget(target) ?? '' });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}
