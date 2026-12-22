import type { JournalEntry } from '../journal';
import type { EntrySend, RefusedReason, Send, TickSend, Unclaimed } from './types';

/**
 * The two localStorage queues from before the store (ticks.ts, journal.ts), in their own format. Two uses:
 * - What they hold is moved into the store.
 * - Where the store can't write (blocked or full), new work goes here, so there is one move and one format, and an older
 *   version of the app still understands it. The extra fields below are ignored by that version.
 */
const TICKS = 'wmt.pending-ticks.v1';
const ENTRIES = 'wmt.pending-journal.v1';

type Extra = { rev?: string; attempts?: number; claimed?: boolean; refused?: { reason: RefusedReason; at: number } };
type OldTick = Extra & { id: string; userId: string; taskId: string; day: string; done: boolean; tickedAt: string; spaceId?: string | null };
/** `user_id` is new: without it, nobody can say whose entry it is. */
type OldEntry = Extra & JournalEntry & { user_id?: string; made_at?: number };

/** One version of one change, wherever it is kept. */
export type Item = {
  rev: string;
  send: Send;
  refused?: { reason: RefusedReason; at: number };
  /** Written before the store, and since claimed: it never takes the place of a newer entry for that day. */
  claimed?: boolean;
};

function read(key: string): unknown[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Throws when the phone refuses, unlike the old queues: the caller has to know. */
function write(key: string, list: unknown[]): void {
  if (list.length) window.localStorage.setItem(key, JSON.stringify(list));
  else window.localStorage.removeItem(key);
}

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTick = (x: unknown): x is OldTick => {
  const t = x as OldTick | null;
  return Boolean(t) && text(t!.id) && text(t!.userId) && text(t!.taskId) && text(t!.day) && typeof t!.done === 'boolean' && !Number.isNaN(Date.parse(t!.tickedAt));
};
const isEntry = (x: unknown): x is OldEntry => {
  const e = x as OldEntry | null;
  return Boolean(e) && text(e!.space_id) && text(e!.day) && text(e!.client_id);
};

/** A short name for a text (cyrb53), to tell one version of an entry from the next without keeping what it says. */
function shortName(of: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < of.length; i += 1) {
    const c = of.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const tickRev = (t: OldTick) => t.rev ?? t.id;
const entryRev = (e: OldEntry) => e.rev ?? `${e.client_id}:${shortName(JSON.stringify([e.mood, e.gratitude, e.reflection, e.voice_file_id, e.prompt, e.share_with, e.share_with_family]))}`;

function tickItem(t: OldTick): Item {
  const send: TickSend = { kind: 'tick', id: t.id, spaceId: t.spaceId ?? null, day: t.day, taskId: t.taskId, done: t.done, madeAt: Date.parse(t.tickedAt), attempts: t.attempts ?? 0 };
  return { rev: tickRev(t), send, ...(t.refused && { refused: t.refused }) };
}

function entryItem(old: OldEntry): Item {
  const { user_id: _user, made_at, attempts, rev: _rev, refused, claimed, ...entry } = old;
  void _user;
  void _rev;
  const send: EntrySend = { kind: 'entry', id: entry.client_id, spaceId: entry.space_id, day: entry.day, entry, madeAt: made_at ?? Date.parse(`${entry.day}T00:00:00Z`), attempts: attempts ?? 0 };
  return { rev: entryRev(old), send, ...(refused && { refused }), ...(claimed && { claimed }) };
}

/** What the old queues hold for this member, oldest first. Never another member's, nor an entry that doesn't say whose. */
export function oldItems(memberId: string): Item[] {
  return [
    ...read(TICKS).filter(isTick).filter((t) => t.userId === memberId).map(tickItem),
    ...read(ENTRIES).filter(isEntry).filter((e) => e.user_id === memberId).map(entryItem),
  ];
}

/** Adds one, or puts it in place of the version with the same `rev`. Throws when the phone refuses. */
export function putOld(memberId: string, item: Item): void {
  const { send, rev, refused, claimed } = item;
  const extra: Extra = { rev, attempts: send.attempts, ...(refused && { refused }), ...(claimed && { claimed }) };
  if (send.kind === 'tick') {
    const old: OldTick = { id: send.id, userId: memberId, taskId: send.taskId, day: send.day, done: send.done, tickedAt: new Date(send.madeAt).toISOString(), spaceId: send.spaceId, ...extra };
    const list = read(TICKS);
    const at = list.findIndex((x) => isTick(x) && x.userId === memberId && tickRev(x) === rev);
    write(TICKS, at < 0 ? [...list, old] : list.map((x, i) => (i === at ? old : x)));
    return;
  }
  const old: OldEntry = { ...send.entry, user_id: memberId, made_at: send.madeAt, ...extra };
  const mine = (x: unknown) => isEntry(x) && x.user_id === memberId;
  // One entry per Space and day, as before: the new one takes the place of one still waiting.
  const replaced = (x: unknown) => mine(x) && (entryRev(x as OldEntry) === rev || (!refused && !(x as OldEntry).refused && (x as OldEntry).space_id === send.spaceId && (x as OldEntry).day === send.day));
  write(ENTRIES, [...read(ENTRIES).filter((x) => !replaced(x)), old]);
}

/** Takes these versions out, and nothing that was added or changed since they were read. True if any was there. */
export function dropOld(memberId: string, revs: ReadonlySet<string>): boolean {
  if (!revs.size) return false;
  let found = false;
  const keep = (key: string, gone: (x: unknown) => boolean) => {
    const list = read(key);
    const rest = list.filter((x) => !gone(x));
    if (rest.length === list.length) return;
    found = true;
    write(key, rest);
  };
  keep(TICKS, (x) => isTick(x) && x.userId === memberId && revs.has(tickRev(x)));
  keep(ENTRIES, (x) => isEntry(x) && x.user_id === memberId && revs.has(entryRev(x)));
  return found;
}

const nobodys = (x: unknown): x is OldEntry => isEntry(x) && !text(x.user_id);

export const unclaimedEntries = (): Unclaimed[] => read(ENTRIES).filter(nobodys).map((e) => ({ id: e.client_id, spaceId: e.space_id, day: e.day }));

/** Notes that it is this member's. Null: it isn't there any more. */
export function claimOld(memberId: string, id: string): Item | null {
  const list = read(ENTRIES);
  const at = list.findIndex((x) => nobodys(x) && x.client_id === id);
  if (at < 0) return null;
  const found = list[at] as OldEntry;
  const newer = list.some((x) => isEntry(x) && x.user_id === memberId && !x.refused && x.space_id === found.space_id && x.day === found.day);
  const owned: OldEntry = { ...found, user_id: memberId, claimed: true, ...(newer && { refused: { reason: 'replaced' as const, at: Date.now() } }) };
  write(ENTRIES, list.map((x, i) => (i === at ? owned : x)));
  return entryItem(owned);
}

export function discardOld(id: string): void {
  write(ENTRIES, read(ENTRIES).filter((x) => !(nobodys(x) && x.client_id === id)));
}
