import { useQuery } from '@tanstack/react-query';
import { mushafAyah } from './quranFocusMetadata';
import { surahName } from './surahNames';
import { supabase } from './supabase';

/**
 * RECITE-TO (plan: docs/engineering/recite-to-plan.md; part 1, the screens): a member records herself reciting a portion,
 * and one person she chose, her buddy or a checker in her circle, listens and answers. Nothing listens, transcribes or
 * judges but that person. Brother to brother and sister to sister, which the database will refuse otherwise (part 2).
 */
export type Portion = { surah: number; from: number; to: number };
export type RecitationStatus = 'waiting' | 'heard' | 'answered' | 'withdrawn' | 'removed' | 'deleted';
export type Recitation = {
  id: string;
  /** Mine to someone, or someone's to me. */
  mine: boolean;
  /** The other person's first name. */
  other: string;
  /** How the listener is known to her: her buddy, or a checker in her circle. */
  listener: 'buddy' | 'checker';
  portion: Portion;
  sent_at: string;
  seconds: number;
  status: RecitationStatus;
  heard_at?: string | null;
  answer?: { seconds?: number | null; rating?: 1 | 2 | 3 | null; feedback?: string | null; at: string } | null;
  file_id?: string | null;
  answer_file_id?: string | null;
};
export type Listener = { id: string; first_name: string; role: 'buddy' | 'checker'; circle?: string };

/** RECITE-TO: how long a recording and its voice answer are kept, heard or not (plan; Muheez may make it 14). */
export const KEEP_DAYS = 30;
/** The voice answer's length (Reviewer, 25 Dec). */
export const ANSWER_SECONDS = 120;

/** How many ayat a surah has, from the Mushaf's own metadata. */
export const ayatIn = (surah: number) => mushafAyah(surah, 1)?.total ?? 0;
/** "Al-Mulk 1 to 10", "Al-Ikhlas 1 to 4", "Al-Kawthar 2". */
export function portionName(p: Portion): string {
  const name = surahName(`${p.surah}:1`);
  return p.from === p.to ? `${name} ${p.from}` : `${name} ${p.from} to ${p.to}`;
}
/** A portion that exists in the Mushaf, in order. */
export const portionOk = (p: Portion) => p.surah >= 1 && p.surah <= 114 && p.from >= 1 && p.to >= p.from && p.to <= ayatIn(p.surah);

/** What the line under a recitation says, for her or for the listener. */
export function recitationLine(r: Recitation, now = Date.now()): string {
  const left = Math.max(0, Math.ceil((Date.parse(r.sent_at) + KEEP_DAYS * 86_400_000 - now) / 86_400_000));
  switch (r.status) {
    case 'waiting': return r.mine ? `Waiting for ${r.other} to listen` : 'Waiting for you to listen';
    case 'heard': return r.mine ? `${r.other} listened` : 'You listened';
    case 'answered': return r.mine ? `${r.other} answered` : 'You answered';
    case 'withdrawn': return r.mine ? 'Not heard. You can send it to someone else' : 'No longer here';
    case 'removed': return `Recording removed after ${KEEP_DAYS} days`;
    case 'deleted': return 'Recording deleted';
    default: return left ? `Kept ${left} more days` : '';
  }
}

export const recitationsKey = (space: string, user: string | null) => ['recitations', space, user] as const;
export const listenersKey = (space: string, user: string | null) => ['recitation-listeners', space, user] as const;

/** Part 2 adds these functions to the database; until then the screens are shown on sample data only. */
export function useRecitations(space: string, user: string | null) {
  return useQuery({
    queryKey: recitationsKey(space, user),
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_recitations', { p_space: space });
      if (error) throw error;
      return (data ?? []) as Recitation[];
    },
  });
}
export function useListeners(space: string, user: string | null) {
  return useQuery({
    queryKey: listenersKey(space, user),
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_recitation_listeners', { p_space: space });
      if (error) throw error;
      return (data ?? []) as Listener[];
    },
  });
}
