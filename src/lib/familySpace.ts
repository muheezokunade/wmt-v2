import { useQuery } from '@tanstack/react-query';
import { lostSaves, mayHaveArrived } from './notTwice';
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

/** NOT-TWICE: who is sending, where, and the newest message they could see, which anything sent now comes after. */
export type Thread = { familyId: string; me: string; newest: string | null };
const sameText = lostSaves<{ newest: string | null }>();
const sameVoice = lostSaves();

/** D-13 follow-up: a voice note (already uploaded as a post_voice_note) to the family thread. */
export async function postFamilyVoice(spaceId: string, fileId: string, body = ''): Promise<void> {
  if (sameVoice.unsure(fileId)) {
    const { data, error } = await supabase().from('family_posts').select('id').eq('voice_file_id', fileId).limit(1);
    if (error) throw new Error(error.message);
    if (data?.length) return sameVoice.settled(fileId);
  }
  const { error, status } = await supabase().rpc('post_family_voice', { p_space: spaceId, p_file: fileId, p_body: body });
  if (!error) return sameVoice.settled(fileId);
  if (mayHaveArrived(status)) sameVoice.lost(fileId);
  throw new Error(error.message);
}

export async function postFamilyMessage(spaceId: string, body: string, thread?: Thread): Promise<void> {
  const what = thread && JSON.stringify([thread.familyId, thread.me, body.trim()]);
  const before = what ? sameText.unsure(what) : undefined;
  if (thread && before) {
    // The same words are often sent again on another day, so only a message newer than the thread was then counts.
    let sent = supabase().from('family_posts').select('id').eq('family_id', thread.familyId).eq('author_id', thread.me).eq('body', body.trim());
    if (before.newest) sent = sent.gt('created_at', before.newest);
    const { data, error } = await sent.limit(1);
    if (error) throw new Error(error.message);
    if (data?.length) return sameText.settled(what as string);
  }
  const { error, status } = await supabase().rpc('post_family_message', { p_space: spaceId, p_body: body });
  if (what) sameText.settled(what);
  if (!error) return;
  if (what && mayHaveArrived(status)) sameText.lost(what, before ?? { newest: thread.newest });
  throw new Error(error.message);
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
