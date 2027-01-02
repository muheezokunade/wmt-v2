import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { writeQuran } from './quran';
import { ayahAtOrdinal } from './quranFocusMetadata';
import { surahName } from './surahNames';
import { myDayKey } from './today';

/**
 * FOCUS-NIGHT (Focus part 1; Reviewer, #830 26 Dec 15:00): tonight's recitation (Al-Mulk, As-Sajdah, the last two ayat
 * of Al-Baqarah) and Friday's Al-Kahf, read one ayah at a time. Readings hold ayah numbers (1 to 6236), never words: the
 * text comes from the source, as the reader shows it. They never move her khatm place (c434).
 * Opened to people one at a time: my_focus_night answers null to anyone it isn't open to, and nothing shows.
 * Behind VITE_FOCUS_NIGHT: on in previews and production, unless the repository variable FOCUS_NIGHT_OFF is true.
 */
export const focusNightEnabled = import.meta.env.VITE_FOCUS_NIGHT === 'true';

export type FocusReading = {
  id: string; kind: 'night' | 'kahf';
  /** Ayah numbers, 1 to 6236. */
  from: number; to: number;
  /** How far she has read it today (an ayah number), or null. */
  upto: number | null;
  /** When today's part was finished. */
  read_at: string | null;
  /** When she last read some of it today (the time of a part read before she stopped). */
  marked_at: string | null;
  pages: number;
};
export type FocusNight = {
  day: string; friday: boolean;
  night: FocusReading[];
  kahf: FocusReading | null;
  night_action: string | null; kahf_action: string | null;
  night_action_title: string | null; kahf_action_title: string | null;
  /** Whether each linked action is ticked on Today today. */
  night_ticked: boolean; kahf_ticked: boolean;
  /** Every action of hers that hasn't ended, and always the linked ones. */
  actions: Array<{ series: string; title: string }>;
  /** When today closes on her clock ("23:00"), whether it has, and whether something overdue waits (c538 2). */
  closes_at: string; closed: boolean; overdue: boolean;
};

export const focusNightKey = (space: string, user: string | undefined) => ['focus-night', space, user ?? 'none'] as const;

export function useFocusNight(space: string, user: string | undefined, enabled = true) {
  return useQuery({
    queryKey: focusNightKey(space, user),
    // Its callers check the build switch (the route, and the home only renders this when it's on).
    enabled: enabled && Boolean(user),
    queryFn: async () => (await writeQuran('my_focus_night', { p_space: space })) as FocusNight | null,
    retry: false,
  });
}

/** Turn tonight's list and Friday's Al-Kahf on or off, each with one of her own actions to tick (or none). */
export function useSetFocusNight(space: string, user: string | undefined) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (v: { night: boolean; kahf: boolean; nightAction: string | null; kahfAction: string | null }) =>
      (await writeQuran('set_focus_night', { p_space: space, p_night: v.night, p_kahf: v.kahf, p_night_action: v.nightAction, p_kahf_action: v.kahfAction })) as FocusNight,
    onSuccess: (data) => cache.setQueryData(focusNightKey(space, user), data),
  });
}

/** She read up to this ayah. Finishing the list (or Friday's Al-Kahf) may tick an action, so Today is read again. */
export async function markFocusReading(space: string, reading: string, upto: number): Promise<FocusNight> {
  return (await writeQuran('mark_focus_reading', { p_space: space, p_reading: reading, p_upto: upto })) as FocusNight;
}
export function useMarkFocusReading(space: string, user: string | undefined) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (v: { reading: string; upto: number }) => markFocusReading(space, v.reading, v.upto),
    onSuccess: (data) => {
      cache.setQueryData(focusNightKey(space, user), data);
      if (user) void cache.invalidateQueries({ queryKey: myDayKey(space, user) });
      void cache.invalidateQueries({ queryKey: ['quran', space, user] });
    },
  });
}

/** "Al-Mulk", "As-Sajdah", "The last two ayat of Al-Baqarah", "Al-Kahf": a whole surah by its name, or the ayat of it. */
export function readingName(r: Pick<FocusReading, 'from' | 'to'>): string {
  const first = ayahAtOrdinal(r.from);
  const last = ayahAtOrdinal(r.to);
  if (!first || !last) return '';
  // The app's own names ("As-Sajdah", "Al-Baqarah"), as everywhere else.
  const name = surahName(first.key);
  if (first.verse === 1 && last.verse === last.total && first.surah === last.surah) return name;
  if (first.surah === last.surah && last.verse === last.total && r.to - r.from === 1) return `The last two ayat of ${name}`;
  return `${name} ${first.verse} to ${last.verse}`;
}

export const ayatIn = (r: Pick<FocusReading, 'from' | 'to'>) => r.to - r.from + 1;
/** How many ayat of it she has read today. */
export const readCount = (r: FocusReading) => (r.upto === null ? 0 : r.upto - r.from + 1);
export const isFinished = (r: FocusReading) => r.read_at !== null;
/** The ayah to start or continue at, as an ayah number. */
export const nextAyah = (r: FocusReading) => (r.upto === null ? r.from : Math.min(r.upto + 1, r.to));
/** "Start As-Sajdah", or "Continue at ayah 13" (the ayah's own number in its surah). */
export function goWords(r: FocusReading): string {
  if (r.upto === null) return `Start ${readingName(r)}`;
  return `Continue at ayah ${ayahAtOrdinal(nextAyah(r))?.verse ?? ''}`;
}
/** The next one to read tonight: the first not finished, in order. */
export const nextReading = (night: FocusReading[]) => night.find((r) => !isFinished(r)) ?? null;

/** "11pm", "10:30pm": the group's own close, said the app's way. */
export function hourWords(hhmm: string): string {
  const [h = 23, m = 0] = hhmm.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}

/** Why a linked action wasn't ticked, when the list was read: something overdue first, or the day had closed (c538 2). */
export function notTickedWords(n: Pick<FocusNight, 'closes_at' | 'closed' | 'overdue'>): string | null {
  if (n.overdue) return 'Read, but not ticked: something from an earlier day is still waiting.';
  if (n.closed) return `Read, but not ticked: today closed at ${hourWords(n.closes_at)}.`;
  return null;
}

/** "Two surahs and two ayat": tonight's list in a few words, as on the approved picture. */
export function listInWords(night: Array<Pick<FocusReading, 'from' | 'to'>>): string {
  const WORD = ['', 'one', 'two', 'three', 'four', 'five'];
  const whole = night.filter((r) => { const a = ayahAtOrdinal(r.from); const b = ayahAtOrdinal(r.to); return a && b && a.verse === 1 && b.verse === b.total; }).length;
  const ayatLeft = night.filter((r) => !(ayahAtOrdinal(r.from)?.verse === 1 && ayahAtOrdinal(r.to)?.verse === ayahAtOrdinal(r.to)?.total)).reduce((n, r) => n + ayatIn(r), 0);
  const parts = [whole ? `${WORD[whole] ?? whole} surah${whole === 1 ? '' : 's'}` : '', ayatLeft ? `${WORD[ayatLeft] ?? ayatLeft} ${ayatLeft === 1 ? 'ayah' : 'ayat'}` : ''].filter(Boolean);
  const words = parts.join(' and ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
