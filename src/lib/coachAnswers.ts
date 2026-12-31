import { useQuery } from '@tanstack/react-query';
import { REPORT_BUILT } from './coach';
import type { ReportReason } from './coachReport';
import { supabase } from './supabase';

/** COACH-REPORT, for the owner alone: what members said about the coach's answers. The database never says who. */
export type CoachAnswerReport = { id: string; reason: ReportReason; line: string | null; answer: string | null; version: string | null; day: string; handled: boolean };
export const coachAnswersKey = (spaceId: string) => ['coach-answers', spaceId] as const;

export function useCoachAnswers(spaceId: string, owner: boolean) {
  return useQuery({
    queryKey: coachAnswersKey(spaceId), enabled: owner && REPORT_BUILT,
    queryFn: async (): Promise<CoachAnswerReport[]> => {
      const { data, error } = await supabase().rpc('coach_reports_for_owner', { p_space: spaceId });
      // It isn't turned on for this group: no part for it on the screen.
      if (error?.code === '42501') return [];
      if (error) throw new Error(error.message);
      return (data ?? []) as CoachAnswerReport[];
    },
  });
}
export async function handleCoachAnswer(id: string, handled: boolean) {
  const { error } = await supabase().rpc('coach_report_handled', { p_id: id, p_handled: handled });
  if (error) throw new Error(error.message);
}
