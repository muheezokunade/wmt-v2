import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from './supabase';

/** D-13: the Family space's read, the check-in thread and nudges (07 C8). */
export type SpaceMember = { user_id: string; first_name: string | null; me: boolean; buddy: boolean; pct: number | null; quiet_days: number | null };
export type FamilySpaceData = { id: string; name: string; target: number; week_pct: number | null; members: SpaceMember[] };
export type FamilyPost = { id: string; author_id: string | null; kind: 'text' | 'prompt'; body: string; created_at: string };

/** A member counts as quiet after 2 days with no tick and no leave (C8). */
export const QUIET_DAYS = 2;

export const familySpaceKey = (spaceId: string, userId: string | null) => ['family-space', spaceId, userId] as const;
export const threadKey = (familyId: string | null) => ['family-thread', familyId] as const;

export function useFamilySpace(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: familySpaceKey(spaceId, userId),
    enabled: Boolean(userId) && isSupabaseConfigured,
    refetchInterval: 60_000,
    queryFn: async (): Promise<FamilySpaceData | null> => {
      const { data, error } = await supabase().rpc('family_space', { p_space: spaceId });
      if (error) throw error;
      return (data ?? null) as FamilySpaceData | null;
    },
  });
}

export function useFamilyThread(familyId: string | null) {
  return useQuery({
    queryKey: threadKey(familyId),
    enabled: Boolean(familyId) && isSupabaseConfigured,
    refetchInterval: 30_000,
    queryFn: async (): Promise<FamilyPost[]> => {
      const { data, error } = await supabase()
        .from('family_posts')
        .select('id, author_id, kind, body, created_at')
        .eq('family_id', familyId as string)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return ((data ?? []) as FamilyPost[]).reverse();
    },
  });
}

export async function postFamilyMessage(spaceId: string, body: string): Promise<void> {
  const { error } = await supabase().rpc('post_family_message', { p_space: spaceId, p_body: body });
  if (error) throw new Error(error.message);
}

export type NudgeResult = 'sent' | 'too_soon' | 'limit';
export async function nudgeFamilyMember(spaceId: string, memberId: string): Promise<NudgeResult> {
  const { data, error } = await supabase().rpc('nudge_family_member', { p_space: spaceId, p_member: memberId });
  if (error) throw new Error(error.message);
  return data as NudgeResult;
}
