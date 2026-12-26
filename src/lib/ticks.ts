import { supabase } from './supabase';

/**
 * Ticks that haven't reached the server yet (07 C1, DEC-22). Every tap is saved here first with
 * its own mutation id and the time it was made, so it survives a refresh or going offline; the
 * app sends it with set_task_done (D-03), which ignores a mutation id it has already seen.
 *
 * The server's cutoff (AUD-01): a tick made before the day's lock is taken if it arrives within 2 hours
 * of the lock; after that it's refused as day_locked, unless "I slept off" reopened the day. The 14 days
 * below only clear out what the phone still holds.
 *
 * TICK-STORAGE (second audit): the phone's storage can be full or blocked. A tap that can't be written there
 * is kept in memory and sent straight away, and `unsavedFor` tells the screen to say "Not saved" until the
 * server has it: a reload before then would lose it.
 *
 * OFFLINE-REFUSED: a tick that arrives while something is overdue is refused, but only for now. It stays here as `held`:
 * not shown as done, and sent again until ticking opens. If its day has locked by then, it's refused as any late tick is.
 */
export type PendingTick = { id: string; userId: string; taskId: string; day: string; done: boolean; tickedAt: string; spaceId?: string; held?: boolean };

const KEY = 'wmt.pending-ticks.v1';
const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000;

/** Ticks the phone couldn't store. */
let memory: PendingTick[] = [];
/** Ticks that are finished with, but that the phone couldn't remove from its storage. */
const finished = new Set<string>();
/** Held ticks that the phone couldn't mark as held. */
const heldHere = new Set<string>();
const isHeld = (t: PendingTick) => t.held || heldHere.has(t.id);

function stored(): PendingTick[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as PendingTick[]) : [];
    return Array.isArray(list) ? list.filter((t) => !finished.has(t.id)) : [];
  } catch {
    return [];
  }
}

const read = (): PendingTick[] => [...stored(), ...memory];

/** True only if the phone really has the list now: some browsers accept a write and keep nothing. */
function store(list: PendingTick[]): boolean {
  try {
    const value = list.length ? JSON.stringify(list) : null;
    if (value === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, value);
    if (window.localStorage.getItem(KEY) !== value) return false;
    finished.clear();
    return true;
  } catch {
    return false;
  }
}

/** There may be room by now: writes down what was only in memory. */
function storeMemory(): void {
  if (memory.length && store(read())) memory = [];
}

function remove(id: string): void {
  if (memory.some((t) => t.id === id)) {
    memory = memory.filter((t) => t.id !== id);
    return;
  }
  if (!store(stored().filter((t) => t.id !== id))) finished.add(id);
}

function hold(id: string): void {
  heldHere.add(id);
  store(stored().map((t) => (t.id === id ? { ...t, held: true } : t)));
}

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/** Queues a tap. `saved` is false when the phone couldn't store it: it's in memory only, so send it now. */
export function queueTick(tick: Omit<PendingTick, 'id' | 'tickedAt'>, now = new Date()): { tick: PendingTick; saved: boolean } {
  const entry = { ...tick, id: newId(), tickedAt: now.toISOString() };
  const saved = store([...stored(), entry]);
  if (!saved) memory.push(entry);
  return { tick: entry, saved };
}

/** The member's unsent ticks for a day, newest tap per action. */
export function pendingFor(userId: string, day: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const t of read().sort((a, b) => a.tickedAt.localeCompare(b.tickedAt))) {
    if (t.userId === userId && t.day === day && !isHeld(t)) out.set(t.taskId, t.done);
  }
  return out;
}

/** Whether this member has any tick, of any day, that the server doesn't have yet. */
export const anyWaiting = (userId: string): boolean => read().some((t) => t.userId === userId);
/** The same, without the ones held because something is overdue: those wait for that, not for the connection. */
export const waitingToSend = (userId: string): boolean => read().some((t) => t.userId === userId && !isHeld(t));

/** The actions with a tap for this day that is only in memory: not on the phone, and not yet taken by the server. */
export function unsavedFor(userId: string, day: string): Set<string> {
  return new Set(memory.filter((t) => t.userId === userId && t.day === day).map((t) => t.taskId));
}

/**
 * TWO-TABS: the app can be open twice (two tabs, or a tab and the installed app) with one list of unsent ticks. Hears
 * the other copy change it, and is given the ticks it took off: sent, or refused. Returns how to stop.
 */
export function onTicksElsewhere(userId: string, changed: (gone: PendingTick[]) => void): () => void {
  const ticks = (raw: string | null): PendingTick[] => {
    try {
      const list = JSON.parse(raw ?? '[]') as PendingTick[];
      return Array.isArray(list) ? list.filter((t) => t.userId === userId) : [];
    } catch {
      return [];
    }
  };
  const hear = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    const left = new Set(ticks(e.newValue).map((t) => t.id));
    changed(ticks(e.oldValue).filter((t) => !left.has(t.id)));
  };
  window.addEventListener('storage', hear);
  return () => window.removeEventListener('storage', hear);
}

export type FlushResult = { sent: number; refused: Array<{ tick: PendingTick; reason: string }>; offline: boolean };

// What the database refuses for good. Anything else (no connection, a lapsed sign-in) waits.
const REFUSALS = ['day_locked', 'day_not_started', 'task_not_on_day', 'not_allowed', 'ticking_blocked', 'space_paused'];

/**
 * Sends the unsent ticks, oldest first. Stops at the first connection problem (they wait for the
 * next try); drops a tick the database refuses (locked day, action no longer on that day) and
 * reports it; holds one refused because ticking is paused, reporting it once; drops ticks older than 14 days, which the database refused long ago.
 *
 * G-03 rapid taps (#27, 15 Dec): one send at a time, each reading the queue afresh, and a tick leaves
 * the queue by its own id. Every tap starts a send; a send that started earlier used to write its old
 * copy of the queue back, which dropped a newer tap. `onSent` runs once the server has taken a tick and
 * before it leaves the queue, so the screen can keep it until the next day read.
 */
let sending: Promise<unknown> = Promise.resolve();

/**
 * TICK-LIMIT: how long one tick waits for an answer. Without a limit, a request that never answers (a phone moving between Wi-Fi
 * and mobile data) held back every tick after it until the app was opened again. The tick stays queued and is sent again; if the
 * first one did arrive, the server knows its mutation id and counts it once.
 */
export const TICK_LIMIT_MS = 15_000;

function answered<T>(request: PromiseLike<T>): Promise<T> {
  return new Promise<T>((give, fail) => {
    const timer = setTimeout(() => fail(new Error('no_answer')), TICK_LIMIT_MS);
    request.then((value) => { clearTimeout(timer); give(value); }, (error: unknown) => { clearTimeout(timer); fail(error); });
  });
}

export function flushTicks(userId: string, now = Date.now(), onSent?: (tick: PendingTick) => void | Promise<void>): Promise<FlushResult> {
  const run = sending.then(() => send(userId, now, onSent));
  sending = run.catch(() => undefined);
  return run;
}

async function send(userId: string, now: number, onSent?: (tick: PendingTick) => void | Promise<void>): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, refused: [], offline: false };
  storeMemory();
  const list = read().sort((a, b) => a.tickedAt.localeCompare(b.tickedAt));
  // Groups found paused in this run: their other held ticks wait for the next one.
  const paused = new Set<string | undefined>();
  for (const tick of list.filter((t) => t.userId === userId)) {
    const held = isHeld(tick);
    if (now - Date.parse(tick.tickedAt) > FOURTEEN_DAYS) {
      result.refused.push({ tick, reason: 'day_locked' });
    } else if (held && paused.has(tick.spaceId)) {
      continue;
    } else {
      let error: { message: string } | null;
      try {
        ({ error } = await answered(supabase().rpc('set_task_done', {
          p_task: tick.taskId,
          p_day: tick.day,
          p_done: tick.done,
          p_mutation: tick.id,
          p_ticked_at: tick.tickedAt,
        })));
      } catch (err) {
        error = { message: err instanceof Error ? err.message : 'offline' };
      }
      if (error) {
        const reason = REFUSALS.find((r) => error.message.includes(r));
        if (!reason) {
          result.offline = true;
          break;
        }
        if (!held || reason !== 'ticking_blocked') result.refused.push({ tick, reason });
        if (reason === 'ticking_blocked') {
          paused.add(tick.spaceId);
          hold(tick.id);
          continue;
        }
      } else {
        result.sent += 1;
        try {
          await onSent?.(tick);
        } catch {
          // The screen's copy is only a convenience: the next day read brings the server's.
        }
      }
    }
    remove(tick.id);
  }
  return result;
}
