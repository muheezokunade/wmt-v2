import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from './supabase';

/** D-13: the Family space's read, the check-in thread and nudges (07 C8). */
export type SpaceMember = { user_id: string; first_name: string | null; me: boolean; buddy: boolean; pct: number | null; quiet_days: number | null;
  /** PAUSE-REQUEST: on a full pause today. */
  paused?: boolean;
  /** FAMILY-MUST: MUST actions still open, only when they're at 80% or more with one open (else null or absent). */
  must_left?: number | null };
export type FamilySpaceData = { id: string; name: string; target: number; week_pct: number | null; members: SpaceMember[] };
export type FamilyPost = {
  id: string;
  author_id: string | null;
  kind: 'text' | 'prompt';
  body: string;
  created_at: string;
  /** A voice note posted to the thread (D-13 follow-up). */
  voice_file_id?: string | null;
  voice?: { duration_seconds: number | null } | null;
  /** HIDE: only whoever wrote it still gets a hidden message. */
  hidden_at?: string | null;
};

/** A member counts as quiet after 2 days with no tick and no leave (C8). */
export const QUIET_DAYS = 2;

export const familySpaceKey = (spaceId: string, userId: string | null) => ['family-space', spaceId, userId] as const;
export const threadKey = (familyId: string | null) => ['family-thread', familyId] as const;

export function useFamilySpace(spaceId: string, userId: string | null, enabled = true) {
  return useQuery({
    queryKey: familySpaceKey(spaceId, userId),
    enabled: Boolean(userId) && isSupabaseConfigured && enabled,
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
        .select('id, author_id, kind, body, created_at, hidden_at, voice_file_id, voice:voice_file_id(duration_seconds)')
        .eq('family_id', familyId as string)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return ((data ?? []) as unknown as FamilyPost[]).reverse();
    },
  });
}

/** D-13 follow-up: a voice note (already uploaded as a post_voice_note) to the family thread. */
export async function postFamilyVoice(spaceId: string, fileId: string, body = ''): Promise<void> {
  const { error } = await supabase().rpc('post_family_voice', { p_space: spaceId, p_file: fileId, p_body: body });
  if (error) throw new Error(error.message);
}

/** OWN-IDS: the same message sent again after a lost answer has the same id, and goes once. */
export async function postFamilyMessage(spaceId: string, body: string, id: string): Promise<void> {
  const { error } = await supabase().rpc('post_family_message', { p_space: spaceId, p_body: body, p_id: id });
  if (error) throw new Error(error.message);
}

export async function reportFamilyMessage(id: string, reason: string): Promise<void> {
  const { error } = await supabase().rpc('report_family_message', { p_message: id, p_reason: reason });
  if (error) throw new Error(error.message);
}

export type NudgeResult = 'sent' | 'too_soon' | 'limit';
export async function nudgeFamilyMember(spaceId: string, memberId: string): Promise<NudgeResult> {
  const { data, error } = await supabase().rpc('nudge_family_member', { p_space: spaceId, p_member: memberId });
  if (error) throw new Error(error.message);
  return data as NudgeResult;
}
