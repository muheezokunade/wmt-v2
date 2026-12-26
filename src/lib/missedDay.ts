import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { formatTimeIn } from './time';
import { taskHour, type DayTask, type MissedReason } from './today';

/**
 * MISSED-DAY-PAGE (Muheez, 23 Dec): one missed day whole: what was left, what was done and when. Everything the page
 * shows, for the member and for an admin, is this one answer (database: missed_day_page). Never read goals, tasks,
 * task_days or day_results for it, not even when this fails: the answer leaves out what an admin mustn't see.
 */
export type MissedDayTask = {
  title: string;
  must: boolean;
  /** 'late': saved after ticking had closed, so it didn't count. */
  state: 'left' | 'done' | 'late';
  /** When they tapped it. */
  ticked_at?: string;
  /** When it reached us, if that was much later (no internet). */
  saved_at?: string;
} & Pick<DayTask, 'anchor' | 'builtin'> & { at_time?: string };
export type MissedDayPage = {
  day: string;
  own: boolean;
  status: 'missed' | 'pardoned';
  reason: MissedReason | null;
  done: number;
  total: number;
  pct: number;
  standard_pct: number;
  lock_at: string;
  time_zone: string;
  /** In the order they were ticked. */
  tasks: MissedDayTask[];
  overdue: Array<{ kind: 'reflection_note' | 'buddy_note' | 'donation' | 'membership_fee'; day: string; to: string | null }>;
  /** These are only ever in the member's own answer. */
  undone?: boolean;
  excused?: boolean;
  set_aside?: Array<{ title: string; why: 'excused' | 'paused' }>;
  owed?: { id: string; kind: 'reflection_note' | 'donation' } | null;
  /** And this only in an admin's. */
  first_name?: string | null;
};

export const missedDayKey = (spaceId: string, day: string, member: string | null) => ['missed-day', spaceId, day, member ?? 'me'] as const;

/** `member` null: my own day. Else a member's, for an owner or admin: each ask is written to the audit log, so it's asked once each time the page opens. */
export function useMissedDay(spaceId: string, day: string | undefined, member: string | null, enabled = true) {
  return useQuery({
    queryKey: missedDayKey(spaceId, day ?? 'none', member),
    enabled: enabled && Boolean(day),
    ...(member ? { gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false } : {}),
    queryFn: async (): Promise<MissedDayPage | null> => {
      const { data, error } = await supabase().rpc('missed_day_page', { p_space: spaceId, p_day: day, ...(member ? { p_member: member } : {}) });
      if (error) throw error;
      return (data ?? null) as MissedDayPage | null;
    },
  });
}

/** "Tue 22 Dec". */
export const missedDayName = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)).replace(',', '');

/** "9:34pm", with its date when that isn't the missed day's: "12:10am Wed 23 Dec". */
export function clockOn(at: string, page: Pick<MissedDayPage, 'day' | 'time_zone'>): string {
  const time = new Date(at);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: page.time_zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
  return `${formatTimeIn(time, page.time_zone)}${date === page.day ? '' : ` ${missedDayName(date)}`}`;
}

/** What wasn't done, any MUST first, then in the order of the day. */
export function leftUndone(page: MissedDayPage): MissedDayTask[] {
  const hour = (t: MissedDayTask) => taskHour({ anchor: t.anchor, at_time: t.at_time ?? null, builtin: t.builtin ?? null });
  return page.tasks.filter((t) => t.state !== 'done').sort((a, b) => Number(b.must) - Number(a.must) || hour(a) - hour(b));
}

const inWords = (list: string[]) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** Why it was missed. The reason is the close's own; this only says it. */
export function whyLine(page: MissedDayPage): string | null {
  const { reason, pct, standard_pct: standard } = page;
  const closed = clockOn(page.lock_at, page);
  if (reason === 'overdue') {
    const whose = page.own ? 'your' : 'a';
    const names = page.overdue.map((o) => (o.kind === 'membership_fee' ? `${page.own ? 'your' : 'the'} membership fee`
      : `${whose} ${o.kind === 'donation' ? 'donation proof' : o.kind === 'buddy_note' ? `voice note to ${o.to ?? (page.own ? 'your buddy' : 'their buddy')}` : 'voice note'} for ${missedDayName(o.day)}`));
    const what = inWords(names) || 'something';
    return `${what.charAt(0).toUpperCase()}${what.slice(1)} ${names.length > 1 ? 'were' : 'was'} overdue when ticking closed, so the day didn’t count.`;
  }
  if (!reason) return null;
  if (page.total > 0 && page.done === 0) return `Nothing was ticked before ${closed}.`;
  if (reason === 'under') {
    return pct < standard ? `A day needs ${standard}%, and this one closed at ${pct}%.` : `This day closed at ${pct}%, under what a day needed then.`;
  }
  const musts = leftUndone(page).filter((t) => t.must).map((t) => `“${t.title}”`);
  const line = musts.length === 0 ? 'A MUST was left open when ticking closed.'
    : musts.length === 1 ? `${musts[0]} is a MUST, and it wasn’t ticked before ${closed}.`
      : musts.length === 2 ? `${inWords(musts)} are MUSTs, and they weren’t ticked before ${closed}.`
        : `${musts.length} MUSTs weren’t ticked before ${closed}. They’re first in the list.`;
  return pct < standard ? `${line} A day also needs ${standard}%.` : line;
}
