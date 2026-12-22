import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';

/** Community → Voice notes: the missed-day notes everyone in the Space can hear, newest first. */
export type SpaceVoiceNote = {
  id: string;
  kind: 'reflection_note' | 'buddy_note';
  seconds: number | null;
  recorded_at: string;
  name: string | null;
  /** A buddy note: whose missed day it was for. */
  for_name: string | null;
  mine: boolean;
};
export type VoiceNotesPage = { notes: SpaceVoiceNote[]; more: boolean; can_remove: boolean };

export const voiceNotesKey = (spaceId: string) => ['space-voice-notes', spaceId] as const;

export function useSpaceVoiceNotes(spaceId: string) {
  return useInfiniteQuery({
    queryKey: voiceNotesKey(spaceId),
    initialPageParam: null as SpaceVoiceNote | null,
    queryFn: async ({ pageParam }): Promise<VoiceNotesPage> => {
      const { data, error } = await supabase().rpc('space_voice_notes', {
        p_space: spaceId,
        ...(pageParam ? { p_before: pageParam.recorded_at, p_before_id: pageParam.id } : {}),
      });
      if (error) throw error;
      return data as VoiceNotesPage;
    },
    getNextPageParam: (last) => (last.more ? (last.notes.at(-1) ?? null) : null),
  });
}

export function useDeleteVoiceNote(spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase().rpc('delete_voice_note', { p_file: id });
      if (error) throw error;
    },
    onSuccess: async (_, id) => {
      qc.removeQueries({ queryKey: ['file-link', id] });
      await Promise.all([qc.invalidateQueries({ queryKey: voiceNotesKey(spaceId) }), qc.invalidateQueries({ queryKey: ['files', spaceId] })]);
    },
  });
}

/**
 * STAR-NOTE (Reviewer, 22 Dec): Privacy says voice notes go after 90 days "unless you star them". `files.starred`
 * and the nightly clean-up already keep a starred note; this is the star. Only her own: the policy on files lets
 * the owner change `starred` and nothing else, so an admin who can see other members' files never sees a star here.
 */
export const starredKey = (spaceId: string, userId: string) => ['starred-voice-notes', spaceId, userId] as const;

export function useMyStarred(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: starredKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase().from('files').select('id')
        .eq('space_id', spaceId).eq('owner_id', userId as string).eq('starred', true);
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
    },
  });
}

export function useStarVoiceNote(spaceId: string, userId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, starred }: { id: string; starred: boolean }) => {
      const { data, error } = await supabase().from('files').update({ starred })
        .eq('id', id).eq('owner_id', userId as string).select('id');
      if (error) throw error;
      // Nothing changed: not hers, or already deleted.
      if (!data || data.length !== 1) throw new Error('not_starred');
    },
    onSuccess: (_, { id, starred }) => {
      qc.setQueryData<string[]>(starredKey(spaceId, userId ?? 'none'), (ids = []) => (starred ? [...new Set([...ids, id])] : ids.filter((x) => x !== id)));
    },
  });
}
