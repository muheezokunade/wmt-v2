/**
 * GOAL-SIM 2: a member's goals and what they've logged, as the engine's lines. Pure. The five prayers are never a line, the
 * same reading is in it once (from the page tracker), and two units or two activities are never added together.
 */
import { addDays, type SimSpan } from './core';
import { activityOf, mushafMost } from './activity';
import { ownRate, type ActionVersion } from './pace';
import type { SimActivity, SimLine } from './projection';
import { isPrayerTitle, simulable } from './simulable';
import { scheduleOf } from './goal';

export type SimGoal = {
  id: string; title: string; pillar: 'faith' | 'health' | 'learning' | 'work'; target_value: number; target_unit: string;
  actions: ReadonlyArray<{ series_id?: string; title: string; amount?: number | null; schedule: 'daily' | 'weekdays' | 'days'; days: readonly number[] | null; starts?: string }>;
};

/** What the reader found. It's turned into lines at once and never kept: nothing past here knows which days were left out. */
export type SimRecords = {
  versions: readonly ActionVersion[];
  /** Ticks since `from`: the action, the day, and how much that tick was. */
  ticks: ReadonlyArray<{ series: string; day: string; amount: number }>;
  /** Closed days that count. */
  days: readonly string[];
  /** False where the action itself was set aside that day. */
  counts: (series: string, day: string) => boolean;
  /** Booked pauses and days off still to come. */
  off: readonly SimSpan[];
  offFor: Readonly<Record<string, readonly SimSpan[]>>;
};

/** The page tracker's own reading: pages since `from`, and pages a day lately (null before there's a pace). */
export type Tracker = { recorded: number; perDay: number | null; /** The action a finished reading ticks. */ linked: string | null };

export type SimLines = {
  today: string;
  lines: SimLine[];
  /** Reading in a goal that may be the reading the tracker already counts: asked about, and not in it until they say. */
  asks: SimLine[];
  /** Booked pauses and days off still to come, for a goal that isn't saved yet. */
  off: readonly SimSpan[];
};

/** The ticks a month would hold if every one were kept, near enough. */
const aMonth = (a: SimGoal['actions'][number]) => (a.schedule === 'daily' ? 30 : a.schedule === 'weekdays' ? 21.5 : (a.days ?? []).length * 4.3);

/**
 * Whether a tick is really an amount of the goal's unit. "Ship the website", 1 launch, with an hour's work on weekdays:
 * twenty ticks a month aren't twenty launches. With every amount left at 1 and a month's ticks nowhere near the month's
 * target, the action is shown as times.
 */
function clearUnit(goal: SimGoal, actions: SimGoal['actions']): boolean {
  if (isPrayerTitle(goal.target_unit)) return false;
  if (actions.some((a) => (a.amount ?? 1) !== 1)) return true;
  const ticks = actions.reduce((n, a) => n + aMonth(a), 0);
  return ticks <= goal.target_value * 3 && ticks >= goal.target_value / 10;
}

export function linesFrom(goals: readonly SimGoal[], records: SimRecords, today: string, from: string, tracker: Tracker | null): SimLines {
  const ticked = new Set(records.ticks.map((t) => `${t.series} ${t.day}`));
  const line = (goal: SimGoal, actions: SimGoal['actions'], activity: SimActivity, key: string, times: boolean): SimLine => {
    const series = new Set(actions.map((a) => a.series_id ?? ''));
    const amountOf = (a: SimGoal['actions'][number]) => (times ? 1 : Math.max(0, a.amount ?? 1));
    const recorded = records.ticks.reduce((n, t) => (series.has(t.series) && t.day >= from && t.day <= today ? n + (times ? 1 : t.amount) : n), 0);
    // New memorisation ends with the Mushaf: the days ahead can't add more than what's left of it.
    const most = activity === 'quran-memorising' && !times ? mushafMost(goal.target_unit) : undefined;
    return {
      key,
      goal: { id: goal.id, title: times ? actions[0]!.title : goal.title, pillar: goal.pillar },
      activity,
      unit: times ? 'times' : goal.target_unit.trim(),
      recorded: { from, amount: recorded },
      counts: actions.map((a) => ({ series: a.series_id ?? '', title: a.title, amount: amountOf(a), schedule: scheduleOf(a), ...(a.starts ? { starts: a.starts } : {}) })),
      ownRate: ownRate({ versions: records.versions.filter((v) => series.has(v.series)), days: records.days, counts: records.counts, ticks: ticked, today }),
      off: records.off,
      offFor: Object.fromEntries(Object.entries(records.offFor).filter(([s]) => series.has(s))),
      ...(most === undefined ? {} : { most: Math.max(0, most - recorded) }),
    };
  };

  const lines: SimLine[] = [];
  const asks: SimLine[] = [];
  const reads = tracker?.perDay != null && tracker.perDay > 0;
  if (tracker && reads) {
    lines.push({ key: 'page-tracker', goal: null, activity: 'quran-reading', unit: 'pages', recorded: { amount: tracker.recorded, from }, counts: [], ownRate: null, ownPerDay: tracker.perDay!, off: records.off });
  }
  for (const goal of goals) {
    const actions = goal.actions.filter((a) => simulable({ title: a.title }) && (a.schedule !== 'days' || (a.days ?? []).length > 0)
      // A finished reading ticks this one: it's in the tracker's pages already.
      && !(reads && tracker!.linked !== null && a.series_id === tracker!.linked));
    if (!actions.length) continue;
    const put = (l: SimLine) => (reads && l.activity === 'quran-reading' ? asks : lines).push(l);
    if (!clearUnit(goal, actions)) {
      for (const a of actions) put(line(goal, [a], activityOf(a, goal), `action:${a.series_id ?? a.title}`, true));
      continue;
    }
    const by = new Map<SimActivity, Array<SimGoal['actions'][number]>>();
    for (const a of actions) by.set(activityOf(a, goal), [...(by.get(activityOf(a, goal)) ?? []), a]);
    for (const [activity, some] of by) put(line(goal, some, activity, by.size === 1 ? `goal:${goal.id}` : `goal:${goal.id}:${activity}`, false));
  }
  return { today, lines, asks, off: records.off };
}

/** Where "recorded" begins: 1 January of the member's year. */
export const yearFrom = (today: string) => `${today.slice(0, 4)}-01-01`;
/** How far back the pace needs ticks: 90 days before today. */
export const paceFromDay = (today: string) => addDays(today, -90);
