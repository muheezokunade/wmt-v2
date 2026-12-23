import { useQuery } from '@tanstack/react-query';
import type { DayStatus } from './today';
import { supabase } from './supabase';

/**
 * FINISH-YOU: History and insights (/you/history) and the coins she earned and spent (/you/shop).
 * Everything comes from tables she can already read for herself (RLS: her own rows): day_results,
 * slept_off_uses, coin_ledger, xp_ledger and member_stats. No new tables. A member moved from the old
 * app has her old days, coins and XP in the same tables (MG-01, MOVE-OWNER), so they show here too.
 */

/** day_results may also hold the grace statuses (D-06), which the app's DayStatus leaves out. */
export type HistoryStatus = DayStatus | 'pardoned' | 'paused';
export type HistoryDay = { day: string; status: HistoryStatus; pct: number };
export type LedgerRow = { amount: number; key: string; day: string | null; created_at: string; reason?: string | null };

/** What a day shows as on the calendar. */
export type Mark = 'on_track' | 'missed' | 'free' | 'leave' | 'slept_off';

export const MARK_WORD: Record<Mark, string> = {
  on_track: 'On track', missed: 'Missed', free: 'Free day', leave: 'Leave', slept_off: 'Slept off',
};

/** A day reopened with "I slept off" shows as slept off whatever it closed as; the rest by status. */
export function markOf(status: HistoryStatus, sleptOff: boolean): Mark {
  if (sleptOff) return 'slept_off';
  if (status === 'perfect' || status === 'met') return 'on_track';
  if (status === 'missed') return 'missed';
  if (status === 'leave' || status === 'pardoned') return 'leave';
  return 'free'; // free, no_tasks, paused: days that don't count
}

const PAGE = 1000; // supabase/config.toml max_rows

/** Every row, a page at a time, so a member with years of history isn't cut at 1,000. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export type MyHistory = {
  days: HistoryDay[];
  sleptOff: string[];
  xp: LedgerRow[];
  coins: LedgerRow[];
  streak: number;
  bestStreak: number;
};

export const historyKey = (spaceId: string, userId: string) => ['my-history', spaceId, userId] as const;
export const coinHistoryKey = (spaceId: string, userId: string) => ['my-coin-history', spaceId, userId] as const;

async function coinRows(spaceId: string, userId: string) {
  return all<LedgerRow>((from, to) => supabase().from('coin_ledger').select('amount, key, day, created_at, reason')
    .eq('space_id', spaceId).eq('user_id', userId).order('created_at').order('id').range(from, to));
}

export function useMyHistory(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: historyKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async (): Promise<MyHistory> => {
      const db = supabase();
      const uid = userId as string;
      const [days, slept, xp, coins, stats] = await Promise.all([
        all<HistoryDay>((from, to) => db.from('day_results').select('day, status, pct')
          .eq('space_id', spaceId).eq('user_id', uid).order('day').range(from, to)),
        all<{ day: string }>((from, to) => db.from('slept_off_uses').select('day')
          .eq('space_id', spaceId).eq('user_id', uid).order('day').range(from, to)),
        all<LedgerRow>((from, to) => db.from('xp_ledger').select('amount, key, day, created_at')
          .eq('space_id', spaceId).eq('user_id', uid).order('created_at').order('id').range(from, to)),
        coinRows(spaceId, uid),
        db.from('member_stats').select('streak, best_streak').eq('space_id', spaceId).eq('user_id', uid).maybeSingle(),
      ]);
      if (stats.error) throw new Error(stats.error.message);
      const s = stats.data as { streak: number; best_streak: number } | null;
      return { days, sleptOff: slept.map((r) => r.day), xp, coins, streak: s?.streak ?? 0, bestStreak: s?.best_streak ?? 0 };
    },
  });
}

/** Her coin ledger alone, for the coins page. */
export function useMyCoinHistory(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: coinHistoryKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: () => coinRows(spaceId, userId as string),
  });
}

// ---- Working it out (pure, tested in history.test.ts) ----

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
/** 0 = Monday. Days are plain dates in the Space's time zone, so no time zone comes into it. */
export const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
export const monthOf = (day: string) => day.slice(0, 7);
/** A ledger row's month: its day, else when it was written (Lagos). */
const lagosDay = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(at));
const rowMonth = (r: LedgerRow) => monthOf(r.day ?? lagosDay(r.created_at));

export type Insights = {
  since: string | null;
  counted: number;
  onTrack: number;
  missed: number;
  perfect: number;
  /** Whole per cent of counted days (on track or missed) that were on track; null with none counted. */
  onTrackPct: number | null;
  bestWeekday: string | null;
  hardestWeekday: string | null;
};

export function insightsOf(days: HistoryDay[]): Insights {
  const byWeekday = WEEKDAYS.map(() => ({ on: 0, all: 0 }));
  let onTrack = 0; let missed = 0; let perfect = 0;
  for (const d of days) {
    if (d.status === 'perfect') perfect += 1;
    // A slept-off day counts as what it closed as: the voucher only reopened it. Free days and leave don't count.
    const on = d.status === 'perfect' || d.status === 'met';
    const miss = d.status === 'missed';
    if (!on && !miss) continue;
    if (on) onTrack += 1; else missed += 1;
    const w = byWeekday[weekdayOf(d.day)];
    if (w) { w.all += 1; if (on) w.on += 1; }
  }
  const counted = onTrack + missed;
  // Best and hardest weekday: the on-track rate on each weekday with at least two counted days. Shown only when
  // they differ, so a member who's on track every day (or has one week) isn't told a weekday is "hardest".
  const rated = byWeekday.map((w, i) => ({ i, rate: w.all ? w.on / w.all : 0, all: w.all })).filter((w) => w.all >= 2);
  let best: string | null = null; let hardest: string | null = null;
  if (rated.length >= 2) {
    const sorted = [...rated].sort((a, b) => b.rate - a.rate || b.all - a.all || a.i - b.i);
    const top = sorted[0]; const bottom = sorted[sorted.length - 1];
    if (top && bottom && top.rate > bottom.rate) { best = WEEKDAYS[top.i] ?? null; hardest = WEEKDAYS[bottom.i] ?? null; }
  }
  return {
    since: days[0]?.day ?? null,
    counted, onTrack, missed, perfect,
    onTrackPct: counted ? Math.round((onTrack / counted) * 100) : null,
    bestWeekday: best, hardestWeekday: hardest,
  };
}

export type MonthTotals = { month: string; xp: number; earned: number; spent: number };

/** XP and coins by month, newest first. Coins split into earned (+) and spent (−); XP is the net. */
export function totalsByMonth(xp: LedgerRow[], coins: LedgerRow[]): MonthTotals[] {
  const months = new Map<string, MonthTotals>();
  const get = (m: string) => {
    let t = months.get(m);
    if (!t) { t = { month: m, xp: 0, earned: 0, spent: 0 }; months.set(m, t); }
    return t;
  };
  for (const r of xp) get(rowMonth(r)).xp += r.amount;
  // Corrections (:c1, :f1 ...) settle the same thing again: net them per key first, so a day that went from
  // +3 to +1 reads as +1 earned, not +3 earned and 2 spent.
  for (const { month, amount } of netByKey(coins)) {
    const t = get(month);
    if (amount > 0) t.earned += amount; else t.spent -= amount;
  }
  return [...months.values()].filter((t) => t.xp || t.earned || t.spent).sort((a, b) => b.month.localeCompare(a.month));
}

/** The key a correction settles: day:2027-03-10:c2 → day:2027-03-10. */
export const baseKey = (key: string) => key.replace(/(:[cf]\d+)+$/, '');

export type CoinKind = 'day' | 'buddy' | 'bail' | 'pardon' | 'shop' | 'invite' | 'old' | 'other';
export type CoinEntry = { key: string; kind: CoinKind; amount: number; day: string; month: string; reason: string | null };

const kindOf = (key: string): CoinKind => {
  const p = key.split(':')[0];
  if (p === 'day' || p === 'buddy' || p === 'bail' || p === 'pardon' || p === 'shop' || p === 'invite') return p;
  if (p === 'legacy') return 'old';
  return 'other';
};

/** Coins by what they were for (one line per day, bail-out, reward ...), netting corrections; zeros left out. */
export function netByKey(coins: LedgerRow[]): CoinEntry[] {
  const byKey = new Map<string, CoinEntry>();
  for (const r of coins) {
    const key = baseKey(r.key);
    const day = r.day ?? lagosDay(r.created_at);
    const e = byKey.get(key);
    if (e) e.amount += r.amount;
    else byKey.set(key, { key, kind: kindOf(key), amount: r.amount, day, month: monthOf(day), reason: r.reason ?? null });
  }
  return [...byKey.values()].filter((e) => e.amount !== 0);
}

/** Newest first, for the coins page. */
export function coinEntries(coins: LedgerRow[]): CoinEntry[] {
  return netByKey(coins).sort((a, b) => b.day.localeCompare(a.day) || a.key.localeCompare(b.key));
}

/**
 * TIDY-LABELS (Reviewer, 19 Dec): no member sees "old app" outside the Move me card. The ledgers are append-only,
 * so the move's wording stays in their reasons: drop a leading "Old app: " and say what's left, and show the move's
 * own line as "Coins from your history".
 */
export function memberReason(reason: string | null | undefined): string | null {
  const r = (reason ?? '').trim();
  if (!r) return null;
  if (/^moved from the old app/i.test(r)) return 'Coins from your history';
  const rest = r.replace(/^old app:\s*/i, '').trim();
  if (!rest || /old app/i.test(rest)) return 'Coins from your history';
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

const dayLine = (amount: number) => (amount === 3 ? 'A perfect day' : amount === 1 ? 'A day on track' : 'Your day');

/**
 * N-84, N-101: every line says what the coins were for, in the words the earn list and Grace use: "A day on track",
 * "A perfect day", "Your buddy's perfect day", "A friend you invited joined"; a bail-out is "Paid with coins for a missed
 * day" (Grace's "Use coins instead"). A moved day's "daily check-in" reads as the day it was.
 */
export function coinLine(e: CoinEntry): string {
  switch (e.kind) {
    case 'day': return dayLine(e.amount);
    case 'buddy': return 'Your buddy’s perfect day';
    case 'bail': return e.amount < 0 ? 'Paid with coins for a missed day' : 'Coins back for a missed day';
    case 'pardon': return e.amount < 0 ? 'Stood in for your buddy’s pardon' : 'Pardon coins back';
    case 'shop': return e.amount < 0 ? 'Coin shop reward' : 'Coin shop, returned';
    case 'invite': return e.amount > 0 ? 'A friend you invited joined' : 'Your friend’s payment was refunded';
    case 'old': return /^(old app:\s*)?daily check-?in$/i.test((e.reason ?? '').trim()) ? dayLine(e.amount) : memberReason(e.reason) ?? 'Coins from your history';
    default: return memberReason(e.reason) ?? (e.amount < 0 ? 'Coins spent' : 'Coins earned');
  }
}

/**
 * A calendar cell. `mark` is the closed day's; `uncounted` is a past day since she joined with no closed day on record
 * (M-46: the hero counts only closed days, so these show as "Not counted"); `today` is the day still open.
 * `closing` is yesterday with nothing closed yet: days close in a run every 15 minutes after the 11pm lock, so just
 * after midnight it isn't closed yet, and isn't "Not counted" either (Reviewer, #748).
 */
export type CalendarCell = { day: string; mark: Mark | null; uncounted: boolean; today: boolean; closing: boolean };
export type CalendarMonth = { month: string; lead: number; days: CalendarCell[] };

/**
 * Month grids, newest first, from her first day to today (or her last closed day, if that's later).
 * lead = blank cells before the 1st (Monday first).
 */
const dayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export function calendarOf(days: HistoryDay[], sleptOff: string[], today?: string): CalendarMonth[] {
  const first = days[0]?.day; const lastClosed = days[days.length - 1]?.day;
  if (!first || !lastClosed) return [];
  const last = today && today > lastClosed ? today : lastClosed;
  const slept = new Set(sleptOff);
  const marks = new Map(days.map((d) => [d.day, markOf(d.status, slept.has(d.day))] as const));
  const out: CalendarMonth[] = [];
  let y = Number(first.slice(0, 4)); let m = Number(first.slice(5, 7));
  const endY = Number(last.slice(0, 4)); const endM = Number(last.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = Array.from({ length }, (_, i): CalendarCell => {
      const day = `${month}-${String(i + 1).padStart(2, '0')}`;
      const mark = marks.get(day) ?? null;
      const isToday = day === today;
      const closing = !mark && Boolean(today) && day === dayBefore(today as string);
      return { day, mark, today: isToday, closing, uncounted: !mark && !isToday && !closing && day > first && day <= last && (!today || day < today) };
    });
    out.push({ month, lead: weekdayOf(`${month}-01`), days: cells });
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out.reverse();
}

export const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`));
export const dayName = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
