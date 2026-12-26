import type { JournalEntry } from '../journal';
import { aside, asideKey, isTick, keep, oldTicks, read, text, TICKS, type Item, type Sent } from './tap';
import type { EntrySend, Send, Unclaimed } from './types';

/**
 * localStorage, for three things (tap.ts has what a tap needs of it):
 * - The two queues from before the store (ticks.ts, journal.ts), which are moved into it.
 * - Every tap on an action, in the moment it is made: the store needs a little time, and the page may go before that.
 * - New work, where the store can't write (blocked or full). Each piece has a key of its own: with one list for all, as
 *   in the old queues, two tabs that write at the same moment lose one another's.
 */
const ENTRIES = 'wmt.pending-journal.v1';

/** `user_id`: not written by any version so far. Without it, nobody can say whose entry it is. */
type OldEntry = JournalEntry & { user_id?: string };

/** Throws when the phone refuses, unlike the old queues: the caller has to know. */
function write(key: string, list: unknown[]): void {
  if (list.length) window.localStorage.setItem(key, JSON.stringify(list));
  else window.localStorage.removeItem(key);
}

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

const entryRev = (e: OldEntry) => `${e.client_id}:${shortName(JSON.stringify([e.mood, e.gratitude, e.reflection, e.voice_file_id, e.prompt, e.share_with, e.share_with_family]))}`;

function entryItem(old: OldEntry): Item {
  const { user_id: _user, ...entry } = old;
  void _user;
  const send: EntrySend = { kind: 'entry', id: entry.client_id, spaceId: entry.space_id, day: entry.day, entry, madeAt: Date.parse(`${entry.day}T00:00:00Z`), attempts: 0 };
  return { rev: entryRev(old), send, undated: true };
}

const listed = (memberId: string): Item[] => [
  ...oldTicks(memberId),
  ...read(ENTRIES).filter(isEntry).filter((e) => e.user_id === memberId).map(entryItem),
];

/** What waits in localStorage for this member, oldest first. Never another member's, nor an entry that doesn't say whose. */
export function oldItems(memberId: string): Item[] {
  const own = aside(memberId);
  const known = new Set(own.map((x) => x.rev));
  const waiting = own.flatMap((x) => (x.item && !x.gone ? [x.item] : []));
  const old = listed(memberId).filter((i) => !known.has(i.rev));
  const is = (kind: Send['kind']) => (i: Item) => i.send.kind === kind;
  return [
    ...[...old.filter(is('tick')), ...waiting.filter(is('tick'))].sort((x, y) => x.send.madeAt - y.send.madeAt),
    ...waiting.filter(is('entry')),
    // Not after a newer one for that day.
    ...old.filter(is('entry')).map((i): Item => (own.some((x) => (x.sent && sameDay(x.sent, i.send)) || (x.item && !x.item.refused && sameDay(x.item.send, i.send))) ? { ...i, refused: { reason: 'replaced', at: Date.now() } } : i)),
  ];
}

const sameDay = (a: Send | Sent, b: Send | Sent) => a.kind === 'entry' && b.kind === 'entry' && a.spaceId === b.spaceId && a.day === b.day;

/** Puts one aside, or puts it in place of the version with the same `rev`. Throws when the phone refuses. */
export function putAside(memberId: string, item: Item): void {
  const there = aside(memberId);
  const n = there.find((x) => x.rev === item.rev)?.n ?? (there.at(-1)?.n ?? 0) + 1;
  keep(memberId, { rev: item.rev, n, item });
  // One entry per Space and day: the new one takes the place of one still waiting.
  if (!item.refused) for (const x of there) if (x.item && !x.gone && !x.item.refused && x.rev !== item.rev && sameDay(x.item.send, item.send)) window.localStorage.removeItem(asideKey(memberId, x.rev));
}

/** One more try without a clear answer, for what has a key of its own. Changes nothing else, and never brings one back. */
export function triedAside(memberId: string, rev: string): void {
  const one = aside(memberId).find((x) => x.rev === rev && x.item && !x.gone);
  if (one?.item) keep(memberId, { ...one, item: { ...one.item, send: { ...one.item.send, attempts: one.item.send.attempts + 1 } } });
}

/** What was sent without the database, for it to hear about. */
export const sentWithout = (memberId: string): Array<{ rev: string; sent: Sent; at: number }> => aside(memberId).flatMap((x) => (x.sent && x.gone ? [{ rev: x.rev, sent: x.sent, at: x.gone }] : []));

/** Notes that it was sent, in place of the item itself. True if it was here. */
export function noteSent(memberId: string, { rev, send }: Item, at: number, evenIfNew: boolean): boolean {
  const here = window.localStorage.getItem(asideKey(memberId, rev)) !== null || listed(memberId).some((i) => i.rev === rev);
  if (!here && !evenIfNew) return false;
  const { kind, day, madeAt } = send;
  keep(memberId, { rev, n: 0, gone: at, sent: kind === 'tick' ? { kind, day, taskId: send.taskId, done: send.done, madeAt } : { kind, day, spaceId: send.spaceId, madeAt } });
  return here;
}

/**
 * These are finished with here. What had a key of its own is removed; what is in the old lists is noted as gone, and
 * leaves them later (tidyLists). True if any was there.
 */
export function dropOld(memberId: string, revs: ReadonlySet<string>): boolean {
  if (!revs.size) return false;
  const inLists = new Set(listed(memberId).map((i) => i.rev));
  let found = false;
  for (const rev of revs) {
    const key = asideKey(memberId, rev);
    const now = window.localStorage.getItem(key);
    found ||= now !== null || inLists.has(rev);
    try {
      if (inLists.has(rev)) keep(memberId, { rev, n: 0, gone: Date.now() });
      else if (now !== null) window.localStorage.removeItem(key);
    } catch {
      // No room for the note. Taking it out needs none.
      window.localStorage.removeItem(key);
      takeOut(memberId, new Set([rev]));
    }
  }
  return found;
}

function takeOut(memberId: string, revs: ReadonlySet<string>): void {
  const without = (key: string, isGone: (x: unknown) => boolean) => {
    const list = read(key);
    const rest = list.filter((x) => !isGone(x));
    if (rest.length < list.length) write(key, rest);
  };
  without(TICKS, (x) => isTick(x) && x.userId === memberId && revs.has(x.id));
  without(ENTRIES, (x) => isEntry(x) && x.user_id === memberId && revs.has(entryRev(x)));
}

/** The old lists may be written by a page with an older version, and another tab sees that a moment late. So not at once. */
export const TIDY_MS = 3000;
const NOTE_MS = 24 * 60 * 60 * 1000;

/** Takes out of the old lists what is noted as gone, and forgets notes that no longer have a use. */
export function tidyLists(memberId: string): void {
  const notes = aside(memberId).filter((x) => x.gone);
  if (!notes.length) return;
  takeOut(memberId, new Set(notes.map((x) => x.rev)));
  for (const x of notes) if (!x.sent && Date.now() - (x.gone ?? 0) > NOTE_MS) window.localStorage.removeItem(asideKey(memberId, x.rev));
}

/** Everything of this member's, at once. */
export function removeOld(memberId: string): void {
  write(TICKS, read(TICKS).filter((x) => !(isTick(x) && x.userId === memberId)));
  write(ENTRIES, read(ENTRIES).filter((x) => !(isEntry(x) && x.user_id === memberId)));
  for (const x of aside(memberId)) window.localStorage.removeItem(asideKey(memberId, x.rev));
}

const nobodys = (x: unknown): x is OldEntry => isEntry(x) && !text(x.user_id);

export const unclaimedEntries = (): Unclaimed[] => read(ENTRIES).filter(nobodys).map((e) => ({ id: e.client_id, spaceId: e.space_id, day: e.day }));

/** Notes that it is this member's. False: it isn't there any more. Throws when the phone refuses; it then stays unclaimed. */
export function claimOld(memberId: string, id: string): boolean {
  const old = read(ENTRIES).filter(nobodys).find((e) => e.client_id === id);
  if (!old) return false;
  const item = entryItem(old);
  const newer = oldItems(memberId).some((i) => !i.refused && sameDay(i.send, item.send));
  putAside(memberId, { ...item, ...(newer && { refused: { reason: 'replaced', at: Date.now() } }) });
  discardOld(id);
  return true;
}

export function discardOld(id: string): void {
  write(ENTRIES, read(ENTRIES).filter((x) => !(nobodys(x) && x.client_id === id)));
}
