import { supabase } from './supabase';

/**
 * Ticks that haven't reached the server yet (07 C1, DEC-22). Every tap is saved here first with
 * its own mutation id and the time it was made, so it survives a refresh or going offline; the
 * app sends it with set_task_done (D-03), which ignores a mutation id it has already seen. The
 * database accepts a tick made before the cutoff for up to 14 days.
 */
export type PendingTick = { id: string; userId: string; taskId: string; day: string; done: boolean; tickedAt: string };

const KEY = 'wmt.pending-ticks.v1';
const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000;

function read(): PendingTick[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as PendingTick[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list: PendingTick[]): void {
  try {
    if (list.length) window.localStorage.setItem(KEY, JSON.stringify(list));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked (private window): the tick still goes straight to the server.
  }
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

export function queueTick(tick: Omit<PendingTick, 'id' | 'tickedAt'>, now = new Date()): PendingTick {
  const entry = { ...tick, id: newId(), tickedAt: now.toISOString() };
  write([...read(), entry]);
  return entry;
}

/** The member's unsent ticks for a day, newest tap per action. */
export function pendingFor(userId: string, day: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const t of read().sort((a, b) => a.tickedAt.localeCompare(b.tickedAt))) {
    if (t.userId === userId && t.day === day) out.set(t.taskId, t.done);
  }
  return out;
}

export type FlushResult = { sent: number; refused: Array<{ tick: PendingTick; reason: string }>; offline: boolean };

// What the database refuses for good. Anything else (no connection, a lapsed sign-in) waits.
const REFUSALS = ['day_locked', 'day_not_started', 'task_not_on_day', 'not_allowed', 'ticking_blocked', 'space_paused'];

/**
 * Sends the unsent ticks, oldest first. Stops at the first connection problem (they wait for the
 * next try); drops a tick the database refuses (locked day, action no longer on that day) and
 * reports it; drops ticks older than 14 days, which the database would refuse anyway.
 *
 * G-03 rapid taps (#27, 15 Dec): one send at a time, each reading the queue afresh, and a tick leaves
 * the queue by its own id. Every tap starts a send; a send that started earlier used to write its old
 * copy of the queue back, which dropped a newer tap. `onSent` runs once the server has taken a tick and
 * before it leaves the queue, so the screen can keep it until the next day read.
 */
let sending: Promise<unknown> = Promise.resolve();

export function flushTicks(userId: string, now = Date.now(), onSent?: (tick: PendingTick) => void | Promise<void>): Promise<FlushResult> {
  const run = sending.then(() => send(userId, now, onSent));
  sending = run.catch(() => undefined);
  return run;
}

async function send(userId: string, now: number, onSent?: (tick: PendingTick) => void | Promise<void>): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, refused: [], offline: false };
  const list = read().sort((a, b) => a.tickedAt.localeCompare(b.tickedAt));
  for (const tick of list.filter((t) => t.userId === userId)) {
    if (now - Date.parse(tick.tickedAt) > FOURTEEN_DAYS) {
      result.refused.push({ tick, reason: 'day_locked' });
    } else {
      let error: { message: string } | null;
      try {
        ({ error } = await supabase().rpc('set_task_done', {
          p_task: tick.taskId,
          p_day: tick.day,
          p_done: tick.done,
          p_mutation: tick.id,
          p_ticked_at: tick.tickedAt,
        }));
      } catch (err) {
        error = { message: err instanceof Error ? err.message : 'offline' };
      }
      if (error) {
        const reason = REFUSALS.find((r) => error.message.includes(r));
        if (!reason) {
          result.offline = true;
          break;
        }
        result.refused.push({ tick, reason });
      } else {
        result.sent += 1;
        try {
          await onSent?.(tick);
        } catch {
          // The screen's copy is only a convenience: the next day read brings the server's.
        }
      }
    }
    write(read().filter((t) => t.id !== tick.id));
  }
  return result;
}
