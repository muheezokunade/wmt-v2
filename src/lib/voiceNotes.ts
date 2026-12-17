import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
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
