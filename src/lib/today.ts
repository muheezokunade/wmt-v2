import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { Anchor, Pillar } from './goals';
import type { PrayerKey } from './prayer';

/** One action on the open day, from my_day (D-02). */
export type DayTask = {
  id: string;
  title: string;
  anchor: Anchor;
  at_time: string | null;
  must: boolean;
  goal_id: string | null;
  pillar: Pillar;
  done: boolean;
  /** D-14: one of the five built-in prayers (no goal); D-19: or Taraweeh, a Ramadan bonus. */
  builtin?: BuiltIn | null;
  /** D-19: a bonus (Taraweeh): on Today and the arc, never in the day's count. */
  bonus?: boolean;
};
export type BuiltIn = PrayerKey | 'taraweeh';
export type DayStatus = 'perfect' | 'met' | 'missed' | 'leave' | 'free' | 'no_tasks';
export type FamilyMember = { user_id: string; first_name: string | null; me: boolean; buddy: boolean; pct: number | null };

export type MyDay = {
  day: string;
  now: string;
  lock_at: string;
  time_zone: string;
  standard_pct: number;
  tasks: DayTask[];
  result: { status: DayStatus; pct: number } | null;
  yesterday: { status: DayStatus; pct: number } | null;
  stats: { coins: number; xp: number; streak: number; best_streak: number };
  week: { on_track: number; closed: number };
  family: { id: string; name: string; members: FamilyMember[] } | null;
  has_goals: boolean;
  plan_month: string | null;
  /** D-06: a day that doesn't count, and comeback mode's focus actions. */
  day_off?: 'free' | 'leave' | 'paused' | null;
  focus?: string[] | null;
  /** D-19: Taraweeh on a Ramadan night. Never counted in tasks, done or the %. */
  bonus?: DayTask[];
};

export const myDayKey = (spaceId: string, userId: string) => ['my-day', spaceId, userId] as const;

/** The Today screen's one read; refreshed every minute and when the app comes back. */
export function useMyDay(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: myDayKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_day', { p_space: spaceId });
      if (error) throw error;
      return data as MyDay;
    },
  });
}

/** D-16: the day after the open day, for an empty day's preview; first_day until a day with actions. */
export type MyTomorrow = { day: string; tasks: DayTask[]; first_day: boolean };

export function useMyTomorrow(spaceId: string, userId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['my-tomorrow', spaceId, userId ?? 'none'],
    enabled: Boolean(userId) && enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_tomorrow', { p_space: spaceId });
      if (error) throw error;
      return data as MyTomorrow;
    },
  });
}

/** Rough hours for actions tied to a prayer or part of the day, until prayer times come (G-17). */
const ANCHOR_HOUR: Record<Anchor, number> = {
  after_fajr: 5.6,
  morning: 7,
  after_zuhr: 13.25,
  after_asr: 16.5,
  after_maghrib: 18.75,
  after_isha: 20.25,
  evening: 21,
  any_time: 14,
  at_time: 12,
};
const ANCHOR_SHORT: Record<Anchor, string> = {
  after_fajr: 'Fajr',
  morning: 'Morning',
  after_zuhr: 'Dhuhr',
  after_asr: 'Asr',
  after_maghrib: 'Maghrib',
  after_isha: 'Isha',
  evening: 'Evening',
  any_time: 'Day',
  at_time: '',
};

/** Real prayer times in hours (G-17), when the member has set a city. */
export type PrayerHours = { fajr: number; dhuhr: number; asr: number; maghrib: number; isha: number };

type Timed = Pick<DayTask, 'anchor' | 'at_time'> & { builtin?: BuiltIn | null };

export function taskHour(task: Timed, prayers?: PrayerHours | null): number {
  // D-19: Taraweeh comes after Isha (and after what's tied to Isha).
  if (task.builtin === 'taraweeh') return prayers ? prayers.isha + 0.5 : ANCHOR_HOUR.after_isha + 0.25;
  // D-14: a built-in prayer sits at the prayer time itself, just before what comes after it.
  if (task.builtin) return prayers ? prayers[task.builtin] : ANCHOR_HOUR[task.anchor] - 0.2;
  if (task.anchor === 'at_time' && task.at_time) {
    const [h, m] = task.at_time.split(':').map(Number);
    return (h ?? 0) + (m ?? 0) / 60;
  }
  if (prayers) {
    // A little after each prayer.
    const after: Partial<Record<DayTask['anchor'], number>> = {
      after_fajr: prayers.fajr + 0.33,
      after_zuhr: prayers.dhuhr + 0.25,
      after_asr: prayers.asr + 0.25,
      after_maghrib: prayers.maghrib + 0.25,
      after_isha: prayers.isha + 0.25,
    };
    const hour = after[task.anchor];
    if (hour !== undefined) return hour;
  }
  return ANCHOR_HOUR[task.anchor];
}

/** "5:20", "Fajr", "Day" for the time column; a built-in prayer shows its time, or "Salah". */
export function taskWhen(task: Timed, prayers?: PrayerHours | null): string {
  if (task.builtin === 'taraweeh') return 'Night';
  if (task.builtin) {
    if (!prayers) return 'Salah';
    const hours = prayers[task.builtin];
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
  }
  if (task.anchor === 'at_time' && task.at_time) {
    const [h, m] = task.at_time.split(':').map(Number);
    const hh = (h ?? 0) % 12 || 12;
    return `${hh}:${String(m ?? 0).padStart(2, '0')}`;
  }
  return ANCHOR_SHORT[task.anchor];
}

/** The day's score as the engine counts it (D-03): perfect, on track at the Space standard, or not yet. */
export function score(done: number, total: number, standard: number) {
  const pct = total ? Math.floor((done * 100) / total) : 0;
  const perfect = total > 0 && done === total;
  const met = total > 0 && done * 100 >= standard * total;
  const need = Math.max(0, Math.ceil((standard * total) / 100) - done);
  return { pct, perfect, met, need };
}

const hoursFormatters = new Map<string, Intl.DateTimeFormat>();
const clockFormatters = new Map<string, Intl.DateTimeFormat>();

function timeFormatter(cache: Map<string, Intl.DateTimeFormat>, timeZone: string,
  locale: string, options: Intl.DateTimeFormatOptions) {
  const existing = cache.get(timeZone);
  if (existing) return existing;
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone });
  cache.set(timeZone, format);
  return format;
}

/** Hours since local midnight in a time zone (24.5 = 00:30 the next day, relative to p_day). */
export function hoursIn(timeZone: string, at: Date, day: string): number {
  const parts = timeFormatter(hoursFormatters, timeZone, 'en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const extra = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000) * 24;
  return extra + Number(get('hour')) + Number(get('minute')) / 60;
}

/** "11pm", "11:30pm", "midnight" in the member's own time zone. */
export function clockIn(timeZone: string, at: Date): string {
  const parts = timeFormatter(clockFormatters, timeZone, 'en-GB', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  if (h === 0 && m === 0) return 'midnight';
  const hh = h % 12 || 12;
  return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
