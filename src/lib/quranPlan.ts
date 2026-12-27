import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { writeQuran } from './quran';
import { firstAyahOfPage } from './quranIndex';
import { surahName } from './surahNames';

/**
 * QURAN-PLAN (Focus part 3; Reviewer, #830 26 Dec 18:48 and 19:43; pictures 47d4ee1c): a plan to finish the Qur'an, from
 * the member's khatm place to page 604, by This Ramadan, in 30 days, or by a date. The plan never writes a page: their
 * place moves only through the Mushaf and "Log pages read elsewhere", and the plan reads it.
 * Behind VITE_QURAN_PLAN: on in previews and production unless the repository variable QURAN_PLAN_OFF is true.
 */
export const quranPlanEnabled = import.meta.env.VITE_QURAN_PLAN === 'true';

export type PlanPart = { n: number; from: number; to: number; pages: number; read: number; prayer?: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha' };
export type PlanToday = {
  page: number; left: number; first_day: string; last_day: string; days: number; planned: number;
  finished: boolean; finished_on: string | null;
  waiting?: boolean; over?: boolean; excused?: boolean; heavy?: boolean;
  day_no?: number; from?: number; share?: number; read?: number; parts?: PlanPart[];
};
export type QuranPlan = PlanToday & {
  id: string; finish: 'ramadan' | 'days' | 'date'; split: boolean; action: string | null; from_page: number; starts_on: string;
};
export type QuranPlanState = {
  day: string; page: number; left: number;
  /** The next Ramadan that hasn't ended: expected dates, which the moon may move. */
  ramadan: { year: number; starts_on: string; ends_on: string; days: number; started: boolean } | null;
  plan: QuranPlan | null;
  action_title: string | null;
  /** Their own Qur'an actions, to choose one that the day's pages tick. */
  actions?: Array<{ series: string; title: string }>;
};

export const planKey = (space: string, user: string | undefined) => ['quran-plan', space, user ?? 'none'] as const;

export function useQuranPlan(space: string, user: string | undefined, enabled = true) {
  return useQuery({
    queryKey: planKey(space, user),
    // Its callers check the build switch.
    enabled: enabled && Boolean(user),
    queryFn: async () => (await writeQuran('my_quran_plan', { p_space: space })) as QuranPlanState,
    retry: false,
    // A page left open past 11pm or midnight: today's pages are worked out again when it comes back into view.
    refetchOnWindowFocus: 'always',
  });
}

function usePlanWrite<V>(space: string, user: string | undefined, fn: (v: V) => Promise<unknown>) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (v: V) => (await fn(v)) as QuranPlanState,
    onSuccess: (data) => {
      cache.setQueryData(planKey(space, user), data);
      void cache.invalidateQueries({ queryKey: ['quran', space, user] });
    },
  });
}
export type PlanFinish = 'ramadan' | 'days' | 'date';
export const useStartPlan = (space: string, user: string | undefined) =>
  usePlanWrite(space, user, (v: { finish: PlanFinish; date?: string | null; now?: boolean; split: boolean; action?: string | null }) =>
    writeQuran('start_quran_plan', { p_space: space, p_finish: v.finish, p_date: v.date ?? null, p_now: v.now ?? false, p_split: v.split, p_action: v.action ?? null }));
export const useChangePlanFinish = (space: string, user: string | undefined) =>
  usePlanWrite(space, user, (v: { date: string }) => writeQuran('change_quran_plan_finish', { p_space: space, p_date: v.date }));
/** "Start today" on a plan waiting for 1 Ramadan, in one step. */
export const useStartPlanToday = (space: string, user: string | undefined) =>
  usePlanWrite(space, user, () => writeQuran('start_quran_plan_today', { p_space: space }));
export const useStopPlan = (space: string, user: string | undefined) =>
  usePlanWrite(space, user, () => writeQuran('stop_quran_plan', { p_space: space }));

/** Pages a day for what's left over the days, rounded up, as the database works it out. */
export const pagesADay = (left: number, days: number) => Math.ceil(left / Math.max(1, days));

/** The surah a page begins in, from the Mushaf's own table ("Al-An'am" for page 139). */
export const surahOfPage = (page: number) => surahName(firstAyahOfPage(page) ?? '1:1');

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' });
const at = (day: string) => new Date(`${day}T12:00:00Z`);
/** "Monday 8 February" */
export const longDay = (day: string) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(at(day));
/** "8 March" */
export const shortDay = (day: string) => fmt({ day: 'numeric', month: 'long' }).format(at(day));
export const addDays = (day: string, n: number) => { const d = at(day); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (from: string, to: string) => Math.round((at(to).getTime() - at(from).getTime()) / 86_400_000) + 1;

/** "Read after Dhuhr" for each of the five parts. */
export const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
/** The prayer a part comes after: the database says which (fewer than five pages are spread over the day). */
export const prayerOf = (part: PlanPart) =>
  part.prayer ? PRAYERS[['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].indexOf(part.prayer)]! : PRAYERS[part.n - 1]!;

/** "1 page", "17 pages" (Reviewer, #830 27 Dec 00:42 3). */
export const pageCount = (n: number) => (n === 1 ? '1 page' : `${n} pages`);
/** "Page 139", or "Pages 139 to 155". */
export const pageRange = (from: number, to: number) => (from === to ? `Page ${from}` : `Pages ${from} to ${to}`);
/** "About 1 page a day", "about 17 pages a day". */
export const aDay = (left: number, days: number) => `${pageCount(pagesADay(left, days))} a day`;

/** The part to read next: the first not fully read. */
export const nextPart = (parts: PlanPart[]) => parts.find((p) => p.read < p.pages) ?? null;
