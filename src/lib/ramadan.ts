import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { writeQuran } from './quran';
import { juzPages } from './quranIndex';
import type { QuranPlanState } from './quranPlan';

/**
 * RAMADAN (Claude 4's plan, accepted 26 Dec 22:35; the pictures on c4-ramadan-pictures): the countdown, the member's plan,
 * a family khatm and the last ten nights, from my_ramadan (20270223011000). On in previews and production unless the
 * repository variable RAMADAN_OFF is true; the Reviewer merges it only on its day, after Muheez's yes. Off, nothing
 * calls its functions.
 */
export const ramadanEnabled = import.meta.env.VITE_RAMADAN === 'true';

/** One of the 30 juz as the family sees it: finished with the name, reading with nothing more, or open. */
export type KhatmJuz = { juz: number; state: 'finished' | 'reading' | 'open'; name?: string };
export type MyJuz = { juz: number; from: number; to: number; upto: number; freed: boolean; can_take_back: boolean };
export type FamilyKhatm = {
  id: string;
  family: string | null;
  finished: number;
  juz: KhatmJuz[];
  mine: MyJuz | null;
  finished_by_me: number[];
  /** Once all 30 are finished: everyone who read one, in alphabetical order. */
  together: string[] | null;
};
export type RamadanNight = { night: number; evening_of: string; odd: boolean };
export type RamadanState = {
  day: string;
  ramadan: { year: number; starts_on: string; ends_on: string; days_to_go: number; day_no: number | null; taking_open: boolean } | null;
  family: string | null;
  khatm: FamilyKhatm | null;
  nights: RamadanNight[];
  plan: QuranPlanState;
};

export const ramadanKey = (space: string, user: string | undefined) => ['ramadan', space, user ?? 'none'] as const;

export function useRamadan(space: string, user: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ramadanKey(space, user),
    // Its callers check the build switch.
    enabled: enabled && Boolean(user),
    queryFn: async () => (await writeQuran('my_ramadan', { p_space: space })) as RamadanState,
    retry: false,
  });
}

function useRamadanWrite<V>(space: string, user: string | undefined, fn: (v: V) => Promise<unknown>) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (v: V) => (await fn(v)) as RamadanState,
    onSuccess: (data) => {
      cache.setQueryData(ramadanKey(space, user), data);
      void cache.invalidateQueries({ queryKey: ['quran', space, user] });
    },
  });
}
export const useStartKhatm = (space: string, user: string | undefined) =>
  useRamadanWrite(space, user, () => writeQuran('start_family_khatm', { p_space: space }));
export const useTakeJuz = (space: string, user: string | undefined) =>
  useRamadanWrite(space, user, (v: { reading: string; juz: number }) => writeQuran('take_juz', { p_space: space, p_reading: v.reading, p_juz: v.juz }));
export const useTakeJuzBack = (space: string, user: string | undefined) =>
  useRamadanWrite(space, user, (v: { reading: string }) => writeQuran('take_juz_back', { p_space: space, p_reading: v.reading }));
export const useGiveBackJuz = (space: string, user: string | undefined) =>
  useRamadanWrite(space, user, (v: { reading: string }) => writeQuran('give_back_juz', { p_space: space, p_reading: v.reading }));
export const useMarkJuz = (space: string, user: string | undefined) =>
  useRamadanWrite(space, user, (v: { reading: string; juz: number; upto: number }) =>
    writeQuran('mark_juz', { p_space: space, p_reading: v.reading, p_juz: v.juz, p_upto_page: v.upto }));

/** A juz's pages, from the Mushaf's own table (the same cut as private.juz_pages). */
export function juzSpan(j: number): { from: number; to: number; pages: number } {
  const from = juzPages[j - 1] ?? 1;
  const to = j < 30 ? (juzPages[j] ?? 605) - 1 : 604;
  return { from, to, pages: to - from + 1 };
}

/** Pages read in their juz, and the page to carry on at. */
export function juzRead(m: Pick<MyJuz, 'from' | 'to' | 'upto'>): { read: number; at: number } {
  const read = Math.max(0, m.upto - m.from + 1);
  return { read, at: Math.min(m.to, Math.max(m.from, m.upto + 1)) };
}

/** "Monday 8 February" for a day. */
export function longDate(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
}

/** The night the member is in or coming to: the one that begins this evening, if it's one of the last ten. */
export function tonight(nights: RamadanNight[], day: string): RamadanNight | null {
  return nights.find((n) => n.evening_of === day) ?? null;
}

/** "Juz taken", "One juz at a time" and the rest, said plainly. */
export function ramadanError(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  if (m.includes('juz_taken')) return 'Someone in your family has just taken that juz. Choose another.';
  if (m.includes('one_at_a_time')) return 'You have a juz already. Finish it or give it back, then take the next.';
  if (m.includes('not_started')) return 'Reading counts from 1 Ramadan. Your juz is kept for you until then.';
  if (m.includes('not_yet')) return 'The family khatm opens 7 days before Ramadan.';
  if (m.includes('no_family')) return 'You need a family for a khatm together.';
  if (m.includes('nothing_to_take_back')) return 'Someone else has taken it since.';
  return 'That didn’t work. Please try again.';
}
