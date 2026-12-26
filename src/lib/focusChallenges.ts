import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { writeQuran } from './quran';
import { ayahAtOrdinal } from './quranFocusMetadata';
import { surahName } from './surahNames';

/**
 * FOCUS-CHALLENGES (Focus part 2; Reviewer, #830 26 Dec 15:00; pictures e119f118): a set reading over a number of days,
 * alone, with her buddy or with her family. The challenges are rows an admin adds (public.quran_challenges), not code.
 * Readings hold ayah numbers, never words. A challenge never moves her khatm place (c434). Her excused days wait for her
 * and nobody else is told; others see "finished today", never "not yet".
 * Behind VITE_FOCUS_CHALLENGES: on in previews and production, unless the repository variable FOCUS_CHALLENGES_OFF is true.
 */
export const focusChallengesEnabled = import.meta.env.VITE_FOCUS_CHALLENGES === 'true';

export type ChallengeChoice = {
  id: string; slug: string; name: string;
  /** The admin's own line, or null: the app says it from the pages. */
  line: string | null;
  shape: 'split' | 'every_day' | 'from_place';
  days: number; pages: number; ayat: number | null;
};
export type ChallengeDay = {
  day: string;
  /** Her day's number; null for a day that waited for her (excused). */
  n: number | null;
  state: 'done' | 'waited' | 'today' | 'open' | 'later';
  from: number | null; to: number | null;
};
export type ChallengePerson = {
  id: string; name: string;
  /** A buddy who hasn't said yes. It stays after a no, so a no never shows. */
  invited?: true;
  /** Present only when it's true: nothing stands in its place when it isn't. */
  finished_today?: true;
  finished_on?: string;
};
export type MyChallenge = {
  id: string; slug: string; name: string; shape: ChallengeChoice['shape'];
  with: 'alone' | 'buddy' | 'family'; family: string | null;
  from: number; to: number; days: number;
  starts_on: string; ends_on: string;
  /** Today's number, or null before she starts or on a day that waits for her. */
  day_no: number | null;
  /** How far she has read (an ayah number). */
  upto: number;
  finished_on: string | null;
  today: { part: number; from: number; to: number; pages: number; upto: number } | null;
  timeline: ChallengeDay[];
  people: ChallengePerson[];
  /** Whether anyone is reading it with her now (said yes, hasn't left, still her buddy or family). */
  can_salaam: boolean;
};
export type ChallengeInvitation = {
  id: string; name: string; with: 'buddy' | 'family'; days: number; starts_on: string; from_name: string; family: string | null;
};
export type QuranChallenges = {
  day: string;
  choices: ChallengeChoice[];
  mine: MyChallenge[];
  invitations: ChallengeInvitation[];
  buddy: string | null;
  family: string | null;
};

export const challengesKey = (space: string, user: string | undefined) => ['focus-challenges', space, user ?? 'none'] as const;

export function useQuranChallenges(space: string, user: string | undefined, enabled = true) {
  return useQuery({
    queryKey: challengesKey(space, user),
    // Its callers check the build switch.
    enabled: enabled && Boolean(user),
    queryFn: async () => (await writeQuran('my_quran_challenges', { p_space: space })) as QuranChallenges,
    retry: false,
  });
}

function useChallengeWrite<V>(space: string, user: string | undefined, fn: (v: V) => Promise<unknown>) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (v: V) => (await fn(v)) as QuranChallenges,
    onSuccess: (data) => {
      cache.setQueryData(challengesKey(space, user), data);
      void cache.invalidateQueries({ queryKey: ['quran', space, user] });
    },
  });
}
export const useStartChallenge = (space: string, user: string | undefined) =>
  useChallengeWrite(space, user, (v: { challenge: string; with: 'alone' | 'buddy' | 'family' }) =>
    writeQuran('start_quran_challenge', { p_space: space, p_challenge: v.challenge, p_with: v.with }));
export const useAnswerChallenge = (space: string, user: string | undefined) =>
  useChallengeWrite(space, user, (v: { reading: string; yes: boolean }) =>
    writeQuran('answer_quran_challenge', { p_space: space, p_reading: v.reading, p_yes: v.yes }));
export const useLeaveChallenge = (space: string, user: string | undefined) =>
  useChallengeWrite(space, user, (v: { reading: string }) => writeQuran('leave_quran_challenge', { p_space: space, p_reading: v.reading }));
export const useMarkChallenge = (space: string, user: string | undefined) =>
  useChallengeWrite(space, user, (v: { reading: string; upto: number }) =>
    writeQuran('mark_quran_challenge', { p_space: space, p_reading: v.reading, p_upto: v.upto }));
export async function saySalaam(space: string, reading: string): Promise<'sent' | 'already'> {
  return (await writeQuran('say_quran_salaam', { p_space: space, p_reading: reading })) as 'sent' | 'already';
}

/** The one line under a challenge's name: the admin's, or one said from the Mushaf's pages ("About 7 pages a day"). */
export function choiceLine(c: Pick<ChallengeChoice, 'line' | 'pages' | 'days'>): string {
  if (c.line) return c.line;
  if (c.pages < c.days) return 'Less than a page a day';
  const perDay = Math.round(c.pages / c.days);
  return perDay === 1 ? 'About a page a day' : `About ${perDay} pages a day`;
}

/** "Ayat 146 to 186", or across surahs "An-Naba 1 to An-Nazi'at 12"; a whole surah by its name. */
export function partName(from: number, to: number): string {
  const a = ayahAtOrdinal(from);
  const b = ayahAtOrdinal(to);
  if (!a || !b) return '';
  if (a.surah === b.surah) {
    if (a.verse === 1 && b.verse === b.total) return surahName(a.key);
    return from === to ? `Ayah ${a.verse}` : `Ayat ${a.verse} to ${b.verse}`;
  }
  return `${surahName(a.key)} ${a.verse} to ${surahName(b.key)} ${b.verse}`;
}

/** How many ayat of today's part she has read. */
export const readInPart = (t: NonNullable<MyChallenge['today']>) => Math.max(0, Math.min(t.upto, t.to) - t.from + 1);
/** The ayah to start or continue at (an ayah number). */
export const nextInPart = (t: NonNullable<MyChallenge['today']>) => Math.min(Math.max(t.upto + 1, t.from), t.to);
export const partDone = (t: NonNullable<MyChallenge['today']>) => t.upto >= t.to;

/** "Day 4 of 7": her own count, never past the last, and never a streak. */
export function dayCapsule(c: Pick<MyChallenge, 'day_no' | 'days'>): string | null {
  return c.day_no === null ? null : `Day ${Math.min(c.day_no, c.days)} of ${c.days}`;
}

/** Who it's with, as the header says it. */
export function withWords(c: Pick<MyChallenge, 'with' | 'family' | 'people'>): string {
  if (c.with === 'alone') return 'Just you';
  if (c.with === 'family') return `With ${c.family ?? 'your family'}`;
  return `With ${c.people[0]?.name ?? 'your buddy'}`;
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' });
const at = (day: string) => new Date(`${day}T12:00:00Z`);
/** "Monday" */
export const weekday = (day: string) => fmt({ weekday: 'long' }).format(at(day));
/** "Monday 11 January" */
export const longDay = (day: string) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(at(day));
/** "Monday 11 to Sunday 17 January", or across months "Monday 25 January to Sunday 7 February". */
export function dayRange(from: string, to: string): string {
  const a = at(from); const b = at(to);
  if (a.getUTCMonth() === b.getUTCMonth()) return `${fmt({ weekday: 'long', day: 'numeric' }).format(a)} to ${longDay(to)}`;
  return `${longDay(from)} to ${longDay(to)}`;
}
/** Alone it starts today; together, on the coming Monday (the database's rule, for the button's words). */
export function startsOn(today: string, alone: boolean): string {
  if (alone) return today;
  const d = at(today);
  const iso = ((d.getUTCDay() + 6) % 7) + 1;
  d.setUTCDate(d.getUTCDate() + 8 - iso);
  return d.toISOString().slice(0, 10);
}

/** Her running challenge (one at a time), or the newest she finished this week. */
export const running = (data: QuranChallenges | undefined) => data?.mine.find((c) => !c.finished_on) ?? null;
