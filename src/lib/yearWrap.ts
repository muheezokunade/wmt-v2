import { useQuery } from '@tanstack/react-query';
import { everyRow } from './everyRow';
import { aboutPrayer } from './shareCards';
import { supabase } from './supabase';

/**
 * YEAR-WRAP (Muheez, 31 Dec): what the year's Wrap says beyond the numbers of `wrapped`: the things ticked, the action
 * they came back to most, the strongest month and how often they came back after a missed day. Read from the member's own
 * rows and worked out on the phone. Nothing about other members, and nothing about excused days.
 */
export type WrapExtras = {
  ticks: number;
  top: { title: string; times: number } | null;
  /** Days on track in each month, January first. */
  months: number[];
  comebacks: number;
};

type Day = { day: string; status: string };
type Tick = { task_id: string };
type Task = { id: string; title: string };

const onTrack = (status: string) => status === 'met' || status === 'perfect';
/** The five prayers aren't "the one you kept coming back to": they're owed, and the old app kept them as actions. */
const PRAYER = /\b(fajr|subh|subhi|dhuhr|zuhr|duhr|dhur|asr|maghrib|magrib|isha|ishai|salah|salat|solah|solat|prayers?|pray)\b/i;
/** Fewer than this isn't a habit yet. */
const TOP_AT_LEAST = 5;

export function wrapExtras(days: Day[], ticks: Tick[], tasks: Task[]): WrapExtras {
  const months = Array.from({ length: 12 }, () => 0);
  let comebacks = 0;
  let missed = false;
  for (const d of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    if (d.status === 'missed') missed = true;
    else if (onTrack(d.status)) {
      months[Number(d.day.slice(5, 7)) - 1]! += 1;
      if (missed) comebacks += 1;
      missed = false;
    }
  }
  // An action is a new row each month and each time it changes, so the same words are one action.
  const title = new Map(tasks.map((t) => [t.id, t.title.trim().replace(/\s+/g, ' ')]));
  const times = new Map<string, { title: string; times: number }>();
  for (const { task_id } of ticks) {
    const name = title.get(task_id);
    if (!name || PRAYER.test(name) || aboutPrayer({ title: name })) continue;
    const key = name.toLowerCase();
    const now = times.get(key);
    if (now) now.times += 1; else times.set(key, { title: name, times: 1 });
  }
  const top = [...times.values()].sort((a, b) => b.times - a.times || a.title.localeCompare(b.title))[0];
  return { ticks: ticks.length, top: top && top.times >= TOP_AT_LEAST ? top : null, months, comebacks };
}

export const wrapExtrasKey = (spaceId: string, userId: string | null, year: number) => ['year-wrap', spaceId, userId, year] as const;

export function useWrapExtras(spaceId: string, userId: string | null, year: number) {
  return useQuery({
    queryKey: wrapExtrasKey(spaceId, userId, year),
    enabled: Boolean(userId),
    queryFn: async (): Promise<WrapExtras> => {
      const db = supabase();
      const uid = userId as string;
      const from = `${year}-01-01`;
      const to = `${year}-12-31`;
      const [days, ticks, tasks] = await Promise.all([
        everyRow<Day>((a, b) => db.from('day_results').select('day, status').eq('space_id', spaceId).eq('user_id', uid)
          .gte('day', from).lte('day', to).order('day').range(a, b)),
        everyRow<Tick>((a, b) => db.from('task_days').select('task_id').eq('space_id', spaceId).eq('owner_id', uid).eq('done', true)
          .gte('day', from).lte('day', to).order('day').order('task_id').range(a, b)),
        everyRow<Task>((a, b) => db.from('tasks').select('id, title').eq('space_id', spaceId).eq('owner_id', uid).order('id').range(a, b)),
      ]);
      return wrapExtras(days, ticks, tasks);
    },
  });
}
