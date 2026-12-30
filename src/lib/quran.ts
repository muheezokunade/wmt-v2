import { useQuery } from '@tanstack/react-query';
import { useSpace } from '../app/space';
import { useAuth } from './auth';
import { supabase } from './supabase';
import { pageForAyah } from './quranIndex';
import { SURAH_NAMES } from './surahNames';

export type QuranProgress = {
  today: string; start_page: number; page: number; today_pages: number; month_pages: number; monthly_goal: number;
  focus: string; unit: string; target: number; memorised: number; streak: number;
};
export type HifdhLog = { id: string; day: string; portion: string; units: number; unit: string; firmness: number; revises: string | null;
  /** MEMORISE-PLACES: where the portion is, read only while it's switched on. */
  first_ayah?: string | null; last_ayah?: string | null };
export type CircleRole = 'facilitator' | 'deputy' | 'checker' | 'member';
export type JoinStatus = 'pending' | 'active' | 'declined' | 'left';
export type QuranCircle = { id: string; name: string; goal: string; status?: JoinStatus; role?: CircleRole };
export type CircleMember = { user_id: string; first_name: string | null; member_role: CircleRole; member_status: JoinStatus; pages: number; goal_done: boolean };
type Recitation = { id: string; member_id: string; checker_id: string; portion: string; rating: number | null; feedback: string | null; revision_due_on: string | null };
type Meeting = { id: string; title: string; starts_at: string; quran_attendance: { user_id: string }[] };
type Note = { id: string; sender_id: string; recipient_id: string; kind: 'review' | 'encouragement'; body: string };
export type CircleDetails = { members: CircleMember[]; checks: Recitation[]; meetings: Meeting[]; notes: Note[] };

export type QuranWrite = (name: string, args: Record<string, unknown>) => Promise<unknown>;

// First page containing each juz, Medina Mushaf. https://tanzil.net/docs/quran_metadata
const juzStarts = [1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442, 462, 482, 502, 522, 542, 562, 582];
export const juzAt = (page: number) => juzStarts.filter((start) => start <= page).length;
export const quranDay = (date: string, offset: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * How many days until a portion comes back, by how many firm revisions in a row it has had (then every 30 days).
 * One list for the app and the Goal simulator (REVISION-AHEAD, Reviewer #830 29 Dec 02:55): nobody writes it twice.
 */
export const REVISION_INTERVALS = [1, 3, 7, 14, 30] as const;
export const revisionInterval = (solid: number) => REVISION_INTERVALS[Math.min(solid, REVISION_INTERVALS.length - 1)]!;

export function revisionBank(logs: HifdhLog[], today: string) {
  const recent = quranDay(today, -7);
  const reviews = new Map<string, HifdhLog[]>();
  for (const log of logs) {
    if (!log.revises) continue;
    const history = reviews.get(log.revises) ?? [];
    history.push(log);
    reviews.set(log.revises, history);
  }
  const portions = logs.filter((log) => !log.revises).map((log) => {
    const history = reviews.get(log.id) ?? [];
    history.sort((a, b) => b.day.localeCompare(a.day));
    const last = history[0] ?? log;
    let solid = 0;
    let lastCounted = '';
    for (const revision of history) {
      if (revision.day === lastCounted) continue;
      if (revision.firmness < 4) break;
      solid++;
      lastCounted = revision.day;
    }
    return { ...log, lastDay: last.day, lastFirmness: last.firmness, solid, due: quranDay(last.day, revisionInterval(solid)) };
  }).sort((a, b) => a.due.localeCompare(b.due));
  return {
    recent: portions.filter((log) => log.lastDay >= recent),
    older: portions.filter((log) => log.lastDay < recent),
  };
}

/** UX-GROW (Qur'an home): pages read on each of the last 7 days, today last; 0 for a day with none logged. */
export async function readingWeek(space: string, user: string, today: string): Promise<Array<{ day: string; pages: number }>> {
  const days = Array.from({ length: 7 }, (_, i) => quranDay(today, i - 6));
  const { data, error } = await supabase().from('quran_reading_days').select('day,pages')
    .eq('space_id', space).eq('user_id', user).gte('day', days[0]!).lte('day', today);
  if (error) throw error;
  const read = new Map((data ?? []).map((row: { day: string; pages: number }) => [row.day, row.pages]));
  return days.map((day) => ({ day, pages: read.get(day) ?? 0 }));
}

export const readingWeekKey = (space: string, user: string, today: string) => ['quran-week', space, user, today] as const;
/** Every week of hers, whatever today is: to refresh after pages are logged, read in the Mushaf or in a focus session. */
export const readingWeeksKey = (space: string, user: string | undefined) => ['quran-week', space, user] as const;
export function useReadingWeek(space: string, user: string, today: string | undefined) {
  return useQuery({
    queryKey: readingWeekKey(space, user, today ?? ''),
    enabled: Boolean(user && today),
    queryFn: () => readingWeek(space, user, today!),
  });
}


export const readForm = (data: FormData, name: string) => String(data.get(name) ?? '').trim();

export function useQuran() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const query = useQuery({
    queryKey: ['quran', space, user],
    enabled: !!user,
    queryFn: async () => {
      const db = supabase();
      const settings = await db.from('space_settings').select('module_quran').eq('space_id', space).single();
      if (settings.error) throw settings.error;
      if (!settings.data.module_quran) return null;
      const [progress, logs, circles, memberships] = await Promise.all([
        db.rpc('my_quran_progress', { p_space: space }),
        db.from('quran_hifdh_logs').select(
          // MEMORISE-PLACES: where each portion is, read only while it's switched on (folded away at build when it's off).
          import.meta.env.VITE_MEMORISE_PLACES === 'true' ? 'id,day,portion,units,unit,firmness,revises,first_ayah,last_ayah' as string
            : 'id,day,portion,units,unit,firmness,revises')
          .eq('space_id', space).order('day', { ascending: false }).order('created_at', { ascending: false }),
        db.from('quran_circles').select('id,name,goal').eq('space_id', space).order('name'),
        db.from('quran_circle_members').select('circle_id,status,role').eq('space_id', space).eq('user_id', user!),
      ]);
      for (const result of [progress, logs, circles, memberships]) if (result.error) throw result.error;
      const byCircle = new Map(memberships.data?.map((item) => [item.circle_id, item]));
      return {
        progress: progress.data as QuranProgress,
        logs: logs.data as unknown as HifdhLog[],
        circles: (circles.data ?? []).map((item): QuranCircle => ({
          ...item, status: byCircle.get(item.id)?.status, role: byCircle.get(item.id)?.role,
        })),
      };
    },
  });
  return { ...query, user: user ?? '', space };
}

export function useQuranCircle(id: string | undefined, user: string) {
  return useQuery({
    queryKey: ['quran-circle', id, user],
    enabled: !!id && !!user,
    queryFn: async (): Promise<CircleDetails> => {
      const db = supabase();
      const [members, checks, meetings, notes] = await Promise.all([
        db.rpc('quran_circle_week', { p_circle: id }),
        db.from('quran_recitations').select('id,member_id,checker_id,portion,rating,feedback,revision_due_on').eq('circle_id', id!).order('created_at', { ascending: false }),
        db.from('quran_meetings').select('id,title,starts_at,quran_attendance(user_id)').eq('circle_id', id!).order('starts_at', { ascending: false }),
        db.from('quran_peer_notes').select('id,sender_id,recipient_id,kind,body').eq('circle_id', id!).order('created_at', { ascending: false }),
      ]);
      for (const result of [members, checks, meetings, notes]) if (result.error) throw result.error;
      return { members: members.data ?? [], checks: checks.data ?? [], meetings: meetings.data ?? [], notes: notes.data ?? [] };
    },
  });
}

export const writeQuran: QuranWrite = async (name, args) => {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw error;
  return data;
};

/** UX-GROW (Qur'an home board): the surah a Mushaf page is in, for "Surah Al-An'am" under the page number. */
export function surahAtPage(page: number): string {
  let found = '';
  for (let surah = 1; surah <= 114; surah++) {
    const start = pageForAyah(surah + ':1')?.page ?? 605;
    if (start > page) break;
    found = SURAH_NAMES[surah - 1] ?? found;
  }
  return found;
}

/** The last 7 days' line: days in a row up to today (or up to yesterday, while today has none yet), and the pages. */
export function weekSummary(week: Array<{ pages: number }>): { inARow: number; pages: number } {
  const days = [...week];
  if (days.length && days[days.length - 1]!.pages === 0) days.pop();
  let inARow = 0;
  for (let i = days.length - 1; i >= 0 && days[i]!.pages > 0; i--) inARow++;
  return { inARow, pages: week.reduce((n, d) => n + d.pages, 0) };
}

/** How many memorised portions are due for revision today or earlier. */
export function revisionDue(logs: HifdhLog[], today: string): number {
  const bank = revisionBank(logs, today);
  return [...bank.recent, ...bank.older].filter((p) => p.due <= today).length;
}
