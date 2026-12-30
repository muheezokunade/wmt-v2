/**
 * GOAL-SIM 1b: the member's own reading record for the simulator (Reviewer #830 07:31). Their place in this reading comes
 * from my_quran_progress (the next page to read, so pages read is one less). Their pace is the last 30 days' pages ÷ 30, or
 * ÷ the days since their first record if fewer, and only after 14 days (paceFrom). A pace of 0 is never shown: it's
 * treated as no pace, so they type a number. Read-only, private, and only when the simulator is opened.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { addDays, paceFrom } from './simulator/core';
import type { QuranProgress } from './quran';

export type ReadingRecord = { today: string; place: number; pace: number | null };

/** The pace from the days logged, with the first record ever kept even when it's older than the window. */
export function paceOf(days: ReadonlyArray<{ day: string; pages: number }>, first: string | null, today: string): number | null {
  const records = days.map((d) => ({ day: d.day, amount: d.pages }));
  if (first && !records.some((r) => r.day === first)) records.push({ day: first, amount: 0 });
  const pace = paceFrom(records, today);
  return pace && pace.perDay > 0 ? pace.perDay : null;
}

/** Pages read in this reading, from the next page to read (1 to 604). */
export const placeOf = (progress: Pick<QuranProgress, 'page'>) => Math.min(604, Math.max(0, (progress.page ?? 1) - 1));

export async function readingRecord(space: string, user: string): Promise<ReadingRecord> {
  const db = supabase();
  const progress = await db.rpc('my_quran_progress', { p_space: space });
  if (progress.error) throw progress.error;
  const p = progress.data as QuranProgress;
  // Today and the 30 days before it: the window ends yesterday unless today has a record (paceFrom).
  const from = addDays(p.today, -30);
  const [recent, first] = await Promise.all([
    db.from('quran_reading_days').select('day,pages').eq('space_id', space).eq('user_id', user).gte('day', from).lte('day', p.today),
    db.from('quran_reading_days').select('day').eq('space_id', space).eq('user_id', user).order('day', { ascending: true }).limit(1),
  ]);
  if (recent.error) throw recent.error;
  if (first.error) throw first.error;
  const firstDay = (first.data?.[0] as { day: string } | undefined)?.day ?? null;
  // GOAL-SIM 2: the same pace as Your Future Self shows: days that didn't count don't slow it.
  if (import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true') {
    const { readTracker } = await import('./quranPace');
    return { today: p.today, place: placeOf(p), pace: (await readTracker(space, user, p.today))?.perDay ?? null };
  }
  return { today: p.today, place: placeOf(p), pace: paceOf((recent.data ?? []) as Array<{ day: string; pages: number }>, firstDay, p.today) };
}

export const readingRecordKey = (space: string, user: string) => ['quran-sim-record', space, user] as const;

export function useReadingRecord(space: string, user: string | null, wanted: boolean) {
  return useQuery({ queryKey: readingRecordKey(space, user ?? ''), enabled: wanted && Boolean(user), retry: false, queryFn: () => readingRecord(space, user!) });
}
