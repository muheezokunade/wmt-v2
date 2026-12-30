import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { snapshotOf, type Snapshot } from './simulator/change';
import { goalSimulator3 } from './simulator/flag';
import type { Projection } from './simulator/projection';

/**
 * GOAL-SIM 3: where each goal was heading when they first looked this month (goal_snapshots, 20270223031000). The app writes it
 * when the simulator or the month review opens, and the database keeps the first one. Theirs only. With the switch off, nothing
 * here reads or writes.
 */
export const snapshotsKey = (spaceId: string, userId: string, month: string) => ['goal-snapshots', spaceId, userId, month] as const;

type Row = {
  goal_id: string; taken_on: string; until: string; recorded: number; recorded_from: string; projected: number; activity: string; unit: string;
  basis: 'own' | 'plan'; rate: number; per_week: number; each_time: number | null; series: string[]; engine: number;
};

/** The month's snapshots. `enabled` is false until the screen that shows them is open. */
export function useSnapshots(spaceId: string, userId: string | null, month: string | null, enabled = true) {
  return useQuery({
    queryKey: snapshotsKey(spaceId, userId ?? 'none', month ?? 'none'),
    enabled: goalSimulator3 && enabled && Boolean(userId && month),
    queryFn: async (): Promise<Snapshot[]> => {
      const { data, error } = await supabase().from('goal_snapshots')
        .select('goal_id, taken_on, until, recorded, recorded_from, projected, activity, unit, basis, rate, per_week, each_time, series, engine')
        .eq('space_id', spaceId).eq('month', month);
      if (error) throw error;
      return ((data ?? []) as Row[]).map((r) => ({
        goal: r.goal_id, day: r.taken_on, until: r.until, recorded: Number(r.recorded), from: r.recorded_from, projected: Number(r.projected), activity: r.activity, unit: r.unit,
        basis: r.basis, rate: Number(r.rate), perWeek: Number(r.per_week), each: r.each_time === null ? null : Number(r.each_time), series: [...r.series].sort(), engine: r.engine,
      }));
    },
  });
}

/** Two decimals, as the table keeps them. */
const cents = (n: number) => Math.round(n * 100) / 100;

async function keep(spaceId: string, snapshots: Snapshot[]): Promise<number> {
  const { data, error } = await supabase().rpc('keep_goal_snapshots', {
    p_space: spaceId,
    p_rows: snapshots.map((s) => ({
      goal: s.goal, until: s.until, recorded: cents(s.recorded), from: s.from, projected: cents(s.projected), activity: s.activity, basis: s.basis, rate: cents(s.rate),
      per_week: cents(s.perWeek), each: s.each === null ? null : cents(s.each), series: s.series, engine: s.engine,
    })),
  });
  if (error) throw error;
  return Number(data ?? 0);
}

/**
 * Keeps this month's, once for each opening, when `lines` are there. Quiet: if it can't be kept, the next opening tries again,
 * and until then the month review says "We'll compare from next month". `today`: a line worked out for another day (looking back
 * on last month) is never kept, because it isn't where they're heading now.
 */
export function useKeepSnapshots(spaceId: string, userId: string | null, lines: readonly Projection[] | undefined, today: string): void {
  const queryClient = useQueryClient();
  const sent = useRef('');
  useEffect(() => {
    if (!goalSimulator3 || !userId || !lines) return;
    const rows = lines.map(snapshotOf).filter((s): s is Snapshot => s !== null && s.day === today).slice(0, 50);
    const key = `${userId}|${today}|${rows.map((r) => r.goal).sort().join()}`;
    if (!rows.length || sent.current === key) return;
    sent.current = key;
    void keep(spaceId, rows).then((n) => {
      if (n > 0) void queryClient.invalidateQueries({ queryKey: snapshotsKey(spaceId, userId, `${today.slice(0, 7)}-01`) });
    }).catch(() => undefined);
  }, [spaceId, userId, lines, today, queryClient]);
}
