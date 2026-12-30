/** GOAL-SIM 2: Your Future Self, put together. Pure: the lines, a date and their choices in; what the page shows out. */
import { weeklyMinutes } from './explore';
import { projectLine, type Keeping, type Projection, type SimLine } from './projection';
import type { SimLines } from './lines';

export type FutureChoices = {
  /** Null: each at its own pace, and at 80% where there isn't one. A rate: that for all of them. */
  all: number | null;
  /** One line's own rate, which wins over `all`. */
  each: Readonly<Record<string, number>>;
  /** Lines left out. */
  out: ReadonlySet<string>;
  /** Reading they've said is on top of what the page tracker counts. */
  extra: ReadonlySet<string>;
};

export type FutureLine = { line: SimLine; projection: Projection; out: boolean };
export const PILLAR_ORDER = ['faith', 'health', 'learning', 'work'] as const;
export type FuturePillar = { pillar: (typeof PILLAR_ORDER)[number]; lines: FutureLine[] };

export const keepingFor = (key: string, c: Pick<FutureChoices, 'all' | 'each'>): Keeping => {
  const rate = c.each[key] ?? c.all;
  return rate === null || rate === undefined ? { kind: 'own', otherwise: 0.8 } : { kind: 'rate', rate };
};

/** By pillar, the page tracker's reading under faith. Each line keeps its own unit: there's no total of them, on purpose. */
export function futureOf(found: SimLines, date: string, c: FutureChoices): { pillars: FuturePillar[]; week: ReturnType<typeof weeklyMinutes>; counted: number } {
  const lines = [...found.lines, ...found.asks.filter((l) => c.extra.has(l.key))]
    .map((line): FutureLine => ({ line, projection: projectLine(line, keepingFor(line.key, c), found.today, date), out: c.out.has(line.key) }));
  const pillars = PILLAR_ORDER.map((pillar) => ({ pillar, lines: lines.filter((l) => (l.line.goal?.pillar ?? 'faith') === pillar) })).filter((p) => p.lines.length > 0);
  const inIt = lines.filter((l) => !l.out);
  return { pillars, week: weeklyMinutes(inIt.map((l) => l.projection)), counted: inIt.length };
}
