import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { Anchor, Pillar } from './goals';
import type { PrayerKey } from './prayer';
import { formatClock, formatHHMM, formatHours } from './time';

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
/** MISS-REASON: why the close made a day missed, in the order it decides: overdue at the lock, a MUST, the %. */
/** PRAYERS-APART: 'prayer' (the member's own reason) and 'compulsory' (anyone else's, from 20270222997900). */
export type MissedReason = 'overdue' | 'must' | 'under' | 'prayer' | 'compulsory';

/** PRAYERS-APART: the five prayers apart from her own actions; null before the start date (my_day.prayers). */
export type DayPrayers = { due: number; done: number; left: string[]; compulsory: boolean; own_total: number; own_done: number };
/** SOLO: the buddy as private.buddy_card gives it, the one source for "my buddy" (my_day and my_buddy). */
export type BuddyRow = { user_id: string; first_name: string | null; family_name: string | null; same_family: boolean; pct: number | null;
  must_left?: number | null;
  /** my_day only: the buddy is in my family, so their day (pct, must_left) is in `family`, not here. */
  day_in_family?: boolean };

export type FamilyMember = { user_id: string; first_name: string | null; me: boolean; buddy: boolean; pct: number | null;
  /** FAMILY-MUST: MUST actions still open, only when they're at 80% or more with one open (else null or absent). */
  must_left?: number | null };

/** FAMILY-MUST: "1 MUST left", or nothing. The database sends a number only when the family should see it. */
export function mustLeftWords(n: number | null | undefined): string | null {
  if (!n || n < 1) return null;
  return `${n} MUST${n === 1 ? '' : 's'} left`;
}

export type MyDay = {
  day: string;
  now: string;
  lock_at: string;
  time_zone: string;
  standard_pct: number;
  tasks: DayTask[];
  result: { status: DayStatus; pct: number; reason?: MissedReason | null } | null;
  yesterday: { status: DayStatus; pct: number } | null;
  stats: { coins: number; xp: number; streak: number; best_streak: number };
  week: { on_track: number; closed: number };
  family: { id: string; name: string; members: FamilyMember[] } | null;
  /** SOLO: an admin set her as solo (a buddy, no family). Undefined before 920000. */
  solo?: boolean;
  /** SOLO: her current buddy, wherever they are (my_buddy's row); null when none. Undefined before 920000. */
  buddy?: BuddyRow | null;
  has_goals: boolean;
  plan_month: string | null;
  /** GOALS-CARRY: last month's goals are already in it, as they were. Undefined before that migration. */
  plan_carried?: boolean;
  /** D-06: a day that doesn't count, and comeback mode's focus actions. */
  day_off?: 'free' | 'leave' | 'paused' | null;
  focus?: string[] | null;
  /** D-19: Taraweeh on a Ramadan night. Never counted in tasks, done or the %. */
  bonus?: DayTask[];
  /** RULES-FIRST: signed up but hasn't accepted the rules, so no day counts yet. */
  rules_first?: boolean;
  /** NEWCOMERS: a sign-up's first counted day (never before the season's first day); null or absent for everyone else. */
  first_day?: string | null;
  /** FIRST-PRAYERS: the first day the five prayers count for this member: unticked ones can't make it a missed day. */
  prayers_first?: boolean;
  /** PRAYERS-APART: from the start date, the prayers stand apart and the 80% is her own actions. Absent or null before. */
  prayers?: DayPrayers | null;
  /** EXCUSED-2: her excused period (her own Today only), and the actions it sets aside today. */
  excused?: { ends_on: string } | null;
  /** PAUSE-REQUEST: also the actions an approved partial pause sets aside; `why` says which. */
  /** GOAL-STEPS: the next action of a plan to begin, the member's own Today only. Absent when there's none. */
  up_next?: { id: string; title: string; day: string } | null;
  set_aside?: Array<Pick<DayTask, 'id' | 'title' | 'anchor' | 'at_time' | 'must' | 'goal_id' | 'pillar'> & { why?: 'excused' | 'paused'; builtin?: DayTask['builtin'] }>;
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

/** FIRST-PRAYERS: Today's line on the first day the prayers count. */
export const FIRST_PRAYERS_LINE = 'Your five daily prayers count from today. Tick each one after you pray it.';
/** PRAYERS-APART: on the prayers' first day once they stand apart, "count" would read as the 80% (Reviewer, c681). */
export const FIRST_PRAYERS_APART_LINE = 'Your five daily prayers start today. Tick each one after you pray it.';

/** D-16: the day after the open day, for an empty day's preview; first_day until a day with actions. */
export type MyTomorrow = { day: string; tasks: DayTask[]; first_day: boolean };

export const myTomorrowRead = (spaceId: string, userId: string | null) => ({
  queryKey: ['my-tomorrow', spaceId, userId ?? 'none'],
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await supabase().rpc('my_tomorrow', { p_space: spaceId });
    if (error) throw error;
    return data as MyTomorrow;
  },
});
export function useMyTomorrow(spaceId: string, userId: string | null, enabled: boolean) {
  return useQuery({ ...myTomorrowRead(spaceId, userId), enabled: Boolean(userId) && enabled });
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

/** "5:20am", "Fajr", "Day" for the time column; a built-in prayer shows its time, or "Salah". */
export function taskWhen(task: Timed, prayers?: PrayerHours | null): string {
  if (task.builtin === 'taraweeh') return 'Night';
  if (task.builtin) {
    if (!prayers) return 'Salah';
    return formatHours(prayers[task.builtin]);
  }
  if (task.anchor === 'at_time' && task.at_time) return formatHHMM(task.at_time);
  return ANCHOR_SHORT[task.anchor];
}

/**
 * The day's score as the engine counts it (D-03, private.close_member_day): perfect, on track at the
 * Space standard, or not yet. An open MUST action fails the day when the Space's rule says so (default
 * on, non_negotiable_miss_is_missed_day), whatever the percentage (F-16 review, 13 Dec).
 */
/** The XP a day gives when it closes (day engine: a perfect day 20, a day that counts 10). */
export function dayXp(perfect: boolean, met: boolean): number {
  return perfect ? 20 : met ? 10 : 0;
}

/**
 * XP-NOW (Muheez, 19 Dec): the XP a member sees includes today's, the moment it is earned, and an untick
 * takes it back. The ledger still writes it when the day closes; until then it is added on screen only.
 * Once the day has its result the closed XP is already in stats.xp, so nothing is added.
 */
export function liveXp(stats: number, opts: { closed: boolean; dayOff: boolean; perfect: boolean; met: boolean }): number {
  if (opts.closed || opts.dayOff) return stats;
  return stats + dayXp(opts.perfect, opts.met);
}

export function score(done: number, total: number, standard: number, mustLeft = 0, mustRule = true) {
  const pct = total ? Math.floor((done * 100) / total) : 0;
  const mustOpen = mustRule && mustLeft > 0;
  const perfect = total > 0 && done === total;
  const met = total > 0 && !mustOpen && done * 100 >= standard * total;
  const need = Math.max(0, Math.ceil((standard * total) / 100) - done);
  return { pct, perfect, met, need, mustOpen };
}

/** MISS-REASON: a closed missed day, with the close's own reason. Without one (an older read), only what the % shows. */
export function missedLine(result: { pct: number; reason?: MissedReason | null }, standard: number, prayersLeft?: string): string {
  if (result.reason === 'overdue') return 'Something overdue: a missed day.';
  // PRAYERS-APART: "Asr wasn't ticked: a missed day." (the names come from the prayers block).
  if (result.reason === 'prayer') return prayersLeft ? `${prayersLeft} ticked: a missed day.` : 'A prayer wasn’t ticked: a missed day.';
  if (result.reason === 'must') return 'A MUST not done: a missed day.';
  return result.reason === 'under' || result.pct < standard ? `Under ${standard}%: a missed day.` : 'A missed day.';
}

/** A real Space id (uuid). The /dev previews use made-up ids like 'dev-space', which the API refuses (400). */
export function isSpaceId(spaceId: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(spaceId);
}

export const mustRuleKey = (spaceId: string) => ['must-rule', spaceId] as const;

/** Whether an open MUST action fails the day in this Space (space_settings; on unless an owner turned it off). */
export function useMustRule(spaceId: string) {
  return useQuery({
    queryKey: mustRuleKey(spaceId),
    staleTime: 10 * 60_000,
    // Reviewer 15 Dec: /dev/today has no real Space, so ask nothing; Today then uses the default (on).
    enabled: isSpaceId(spaceId),
    queryFn: async () => {
      const { data, error } = await supabase().from('space_settings').select('non_negotiable_miss_is_missed_day').eq('space_id', spaceId).single();
      if (error) throw error;
      return (data as { non_negotiable_miss_is_missed_day: boolean | null }).non_negotiable_miss_is_missed_day !== false;
    },
  });
}

/** Hours since local midnight in a time zone (24.5 = 00:30 the next day, relative to p_day). */
export function hoursIn(timeZone: string, at: Date, day: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const extra = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000) * 24;
  return extra + Number(get('hour')) + Number(get('minute')) / 60;
}

/** "11:00pm", "11:30pm", "midnight" in the member's own time zone. */
export function clockIn(timeZone: string, at: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  if (h === 0 && m === 0) return 'midnight';
  return formatClock(h, m);
}

/** Each closed day this week (Monday to yesterday), for You's seven boxes in Dawn and Dusk. Their own rows only (RLS). */
export function useMyLastDays(spaceId: string, userId: string | null, day: string | undefined) {
  return useQuery({
    queryKey: ['my-last-days', spaceId, userId ?? 'none', day ?? 'none'],
    enabled: Boolean(userId && day),
    queryFn: async () => {
      const { data, error } = await supabase().from('day_results').select('day, status')
        .eq('space_id', spaceId).eq('user_id', userId as string).gte('day', sixDaysBefore(day as string)).lt('day', day as string);
      if (error) throw error;
      return data as Array<{ day: string; status: DayStatus }>;
    },
  });
}

/** Both are plain dates, so no time zone comes into it. */
const sixDaysBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
