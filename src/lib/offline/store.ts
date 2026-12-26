import { ask, dbName, isFull, openDb, OPEN_MS, removeDb, transact, type Tables } from './db';
import { claimOld, discardOld, dropOld, noteSent, oldItems, putAside, removeOld, sentWithout, tidyLists, TIDY_MS, triedAside, unclaimedEntries } from './oldQueues';
import { knowTap, madeTick, newId, type Item } from './tap';
import type { AddOptions, Added, EntrySend, Kept, MemberStore, OpenStore, Outcome, Refused, SavedCopy, Send, StoreEvent, TickSend } from './types';

/**
 * OFFLINE-1: the member's own database on the phone (types.ts says what it promises).
 *
 * A change can be in three places. Normally it's in IndexedDB. Where that can't write, it's in localStorage, and where
 * that can't either, in this page's memory. A tick is in localStorage first, because only that is done at once. Before anything new is written, what is in the last two is
 * brought into the first, in the same transaction, so the order always stays the order it was done in.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** The database takes ticks up to 14 days back; what we remember about older days has no use. */
const REMEMBER_DAYS = 15;

type SendRow = Item & { seq?: number };
/** What this phone knows of one action on one day. `sent` is kept: a copy of the day read earlier doesn't have it yet. */
type TickRow = { day: string; taskId: string; spaceId: string | null; waiting: { rev: string; done: boolean; madeAt: number } | null; sent: { done: boolean; madeAt: number; at: number } | null };
/** `madeAt`: of the latest entry for that day, waiting or sent. */
type DayRow = { spaceId: string; day: string; waiting: number | null; sentAt: number | null; madeAt: number };

/** What the sender needs besides what the screens see. */
export interface QueueStore extends MemberStore {
  /** Everything to send, in order, after bringing over what waits outside the database. */
  queue(): Promise<Item[]>;
  /** Is this version still wanted? An entry may have been replaced since the queue was read. */
  stillWaiting(rev: string): Promise<boolean>;
  /** Is this waiting in localStorage, because the database can't be used? */
  isOutside(rev: string): boolean;
  settle(item: Item, outcome: Exclude<Outcome, { status: 'offline' | 'signed-out' }>, at?: number): Promise<Refused | null>;
  /** For browsers without Web Locks: true if this page may send for the next `ms`. */
  lease(owner: string, ms: number): Promise<boolean>;
}

const sameEntryDay = (a: Send, b: Send) => a.kind === 'entry' && b.kind === 'entry' && a.spaceId === b.spaceId && a.day === b.day;
const copyKey = (spaceId: string | null, name: string) => [spaceId ?? '', name];
const quiet = <T>(work: () => T): T | undefined => {
  try {
    return work();
  } catch {
    return undefined;
  }
};

/**
 * Writes the change and its waiting send. Returns what was written: a new tick may get a slightly later time. `moved` is
 * for what was made before now and waited elsewhere: it keeps its own time, and doesn't take the place of newer work.
 * (After a crash the browser can bring back something from localStorage that was sent long ago.)
 */
async function put(t: Tables, item: Item, moved = false): Promise<Item> {
  const { rev } = item;
  if (item.refused) {
    await ask(t.refused.put({ send: item.send, reason: item.refused.reason, refusedAt: item.refused.at } satisfies Refused));
    return item;
  }
  if (await ask(t.sends.index('rev').getKey(rev))) return item;
  if (item.send.kind === 'tick') {
    let send = item.send;
    const old = (await ask(t.ticks.get([send.day, send.taskId]))) as TickRow | undefined;
    // The server keeps the tick with the latest time, and on a tie the last to arrive. So a later tap always gets a
    // later time, even in the same millisecond or after the phone's clock was put back.
    const last = Math.max(old?.waiting?.madeAt ?? 0, old?.sent?.madeAt ?? 0);
    if (!moved) send = { ...send, madeAt: Math.max(send.madeAt, last + 1) };
    await ask(t.sends.add({ rev, send } satisfies SendRow));
    if (send.madeAt < last) return { rev, send };
    await ask(t.ticks.put({ day: send.day, taskId: send.taskId, spaceId: send.spaceId ?? old?.spaceId ?? null, waiting: { rev, done: send.done, madeAt: send.madeAt }, sent: old?.sent ?? null } satisfies TickRow));
    return { rev, send };
  }
  let send: EntrySend = item.send;
  const day = (await ask(t.days.get([send.spaceId, send.day]))) as DayRow | undefined;
  if (item.undated && day) return put(t, { rev, send, refused: { reason: 'replaced', at: Date.now() } });
  if (moved && day && send.madeAt < day.madeAt) return item;
  if (day?.waiting != null) {
    const before = (await ask(t.sends.get(day.waiting))) as SendRow | undefined;
    if (before) send = { ...send, id: before.send.id, entry: { ...send.entry, client_id: before.send.id } };
    await ask(t.sends.delete(day.waiting));
  }
  const seq = (await ask(t.sends.add({ rev, send } satisfies SendRow))) as number;
  await ask(t.days.put({ spaceId: send.spaceId, day: send.day, waiting: seq, sentAt: day?.sentAt ?? null, madeAt: send.madeAt } satisfies DayRow));
  return { rev, send };
}

const opened = new Map<string, Promise<QueueStore>>();

/** One store a member in this page, shared by every screen, so that work kept in memory is in one place. */
export const openQueueStore = (memberId: string): Promise<QueueStore> => {
  const known = opened.get(memberId);
  if (known) return known;
  const store = create(memberId, () => {
    if (opened.get(memberId) === store) opened.delete(memberId);
  });
  opened.set(memberId, store);
  return store;
};
export const openStore: OpenStore = openQueueStore;

async function create(memberId: string, forget: () => void): Promise<QueueStore> {
  let db: IDBDatabase | null = null;
  let opening: Promise<IDBDatabase | null> | null = null;
  let ended: 'cleared' | 'closed' | null = null;
  /** In this page only: nowhere else would take it. */
  let memory: Array<Item & { why: 'full' | 'blocked' | 'asked' }> = [];
  /** Sent from outside the database, for ticksFor() and isClosed(). */
  const sentHere: Array<{ send: Send; at: number }> = [];
  /** Answered by the server, but the phone wouldn't write that down. Not sent again; written down at the next chance. */
  const unwritten = new Map<string, { item: Item; outcome: Parameters<QueueStore['settle']>[1]; at: number }>();
  /** Answered by the server, here or in another tab, whatever the storage we share says. Never sent again from here. */
  const answered = new Set<string>();
  /** Ticks made in this page, on their way into the database: `put` makes sure they are later than what is there. */
  const placing = new Set<string>();
  /** Safely in the database, so whatever the old queue still says about them is out of date. */
  const moved = new Set<string>();

  // Telling the screens, here and in other tabs -----------------------------------------------------------------------
  const listeners = new Set<(event: StoreEvent) => void>();
  const channel = quiet(() => new BroadcastChannel(dbName(memberId))) ?? null;
  const tellHere = (event: StoreEvent) => listeners.forEach((listener) => quiet(() => listener(event)));
  const tell = (event: StoreEvent) => {
    tellHere(event);
    quiet(() => channel?.postMessage(event));
  };
  if (channel) {
    channel.onmessage = ({ data }: MessageEvent<StoreEvent | { type: 'answered'; rev: string }>) => {
      if (data.type === 'answered') return void answered.add(data.rev);
      if (data.type === 'cleared') end('cleared');
      tellHere(data);
    };
  }
  const isCleared = () => ended === 'cleared';
  function end(how: 'cleared' | 'closed') {
    if (ended) return;
    ended = how;
    if (how === 'cleared') memory = [];
    db?.close();
    db = null;
    forget();
  }

  // The database ------------------------------------------------------------------------------------------------------
  function connect(): Promise<IDBDatabase | null> {
    if (ended) return Promise.resolve(null);
    if (db) return Promise.resolve(db);
    opening ??= (async () => {
      const found = Promise.resolve().then(() => openDb(dbName(memberId)));
      const use = (fresh: IDBDatabase) => {
        if (ended) {
          fresh.close();
          return null;
        }
        // Another tab removes this member's data: let go, or it can't.
        fresh.onversionchange = (event) => {
          if (event.newVersion === null) {
            end('cleared');
            tellHere({ type: 'cleared' });
          } else {
            // A newer version of the app changes the database. This older page goes on with localStorage.
            fresh.close();
            if (db === fresh) db = null;
          }
        };
        // The browser dropped it (iPhones do, for an app left in the background). The next use opens it again.
        fresh.onclose = () => {
          if (db === fresh) db = null;
        };
        db = fresh;
        return fresh;
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), OPEN_MS); });
        const first = await Promise.race([found, late]);
        if (first) return use(first);
        void found.then((fresh) => {
          if (use(fresh)) tellHere({ type: 'changed' });
        }).catch(() => undefined);
        return null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        opening = null;
      }
    })();
    return opening;
  }

  class NoDatabase extends Error {}
  async function run<T>(mode: IDBTransactionMode, work: (tables: Tables) => Promise<T>): Promise<T> {
    for (let again = false; ; again = true) {
      const use = await connect();
      if (!use) throw new NoDatabase();
      try {
        return await transact(use, mode, work);
      } catch (error) {
        const name = (error as { name?: string } | null)?.name ?? '';
        if (again || !['InvalidStateError', 'UnknownError'].includes(name)) throw error;
        // The connection was lost. `put` and `settle` recognise work they have already done, so once more is safe.
        quiet(() => use.close());
        if (db === use) db = null;
      }
    }
  }

  /** Brings over what waits outside the database. Part of the caller's transaction; `finish` runs once that is written. */
  async function bringOver(t: Tables): Promise<() => void> {
    // The old queue is read once this transaction has its turn, not before. Another tab that moves the same tick writes
    // its note first and takes the tick out of the old queue after, so here it is seen with its note, or not at all.
    await ask(t.moved.count());
    const old = quiet(() => oldItems(memberId)) ?? [];
    const here = memory.filter((m) => m.why !== 'asked');
    const now = Date.now();
    const heard = quiet(() => sentWithout(memberId)) ?? [];
    for (const { rev, sent, at } of heard) {
      const same = (await ask(t.sends.index('rev').get(rev))) as SendRow | undefined;
      if (same) await ask(t.sends.delete(same.seq!));
      await ask(t.moved.put({ at: now }, rev));
      if (sent.kind === 'tick') {
        if (same) await settleTick(t, rev, { ...sent, spaceId: same.send.spaceId }, null, at);
        continue;
      }
      const day = (await ask(t.days.get([sent.spaceId, sent.day]))) as DayRow | undefined;
      const older = day?.waiting != null ? ((await ask(t.sends.get(day.waiting))) as SendRow | undefined) : undefined;
      // Gone already (`same`), or older than what was sent.
      const replaced = day?.waiting != null && (!older || older.send.madeAt <= at);
      if (older && replaced) await ask(t.sends.delete(day!.waiting!));
      await ask(t.days.put({ spaceId: sent.spaceId, day: sent.day, waiting: replaced ? null : (day?.waiting ?? null), sentAt: Math.max(at, day?.sentAt ?? 0), madeAt: Math.max(sent.madeAt, day?.madeAt ?? 0) } satisfies DayRow));
    }
    for (const item of old) {
      if (unwritten.has(item.rev) || (answered.has(item.rev) && !item.refused)) continue;
      const known = (await ask(t.moved.getKey(item.rev))) !== undefined;
      if (item.refused && item.refused.reason !== 'replaced') {
        // Refused without the database, which may hold it too, still waiting.
        const same = (await ask(t.sends.index('rev').get(item.rev))) as SendRow | undefined;
        if (same) await ask(t.sends.delete(same.seq!));
        if (same) await settleRow(t, item, same.seq!, { send: item.send, ...item.refused, refusedAt: item.refused.at }, item.refused.at);
      } else if (known) continue;
      await put(t, item, !placing.has(item.rev));
      await ask(t.moved.put({ at: now }, item.rev));
    }
    for (const { why: _why, ...item } of here) {
      void _why;
      if (!unwritten.has(item.rev) && (item.refused || !answered.has(item.rev))) await put(t, item, true);
    }
    return () => {
      const done = new Set([...old, ...heard].map((i) => i.rev).filter((rev) => !unwritten.has(rev)));
      done.forEach((rev) => moved.add(rev));
      const gone = new Set(here.map((i) => i.rev));
      memory = memory.filter((m) => !gone.has(m.rev));
      // If this fails or is cut off, the notes stop them from being moved twice.
      quiet(() => dropOld(memberId, done));
      tidyLater();
    };
  }

  let tidying: ReturnType<typeof setTimeout> | undefined;
  function tidyLater() {
    tidying ??= setTimeout(() => {
      tidying = undefined;
      if (ended !== 'cleared') quiet(() => tidyLists(memberId));
    }, TIDY_MS);
  }

  const outside = (): Item[] => {
    const seen = new Set<string>();
    return [...(quiet(() => oldItems(memberId)) ?? []), ...memory].filter((i) => !moved.has(i.rev) && (i.refused || !answered.has(i.rev)) && !seen.has(i.rev) && seen.add(i.rev));
  };

  /** A killed browser can forget that localStorage was emptied. What the database says it has had is out of date there. */
  async function lookUpMoved(t: Tables): Promise<void> {
    for (const { rev, refused } of outside()) {
      if ((!refused || refused.reason === 'replaced') && (await ask(t.moved.getKey(rev))) !== undefined) moved.add(rev);
    }
  }

  // Writing -----------------------------------------------------------------------------------------------------------
  /** Adds happen one after the other, so two quick taps keep their order whatever each has to go through. */
  let adding: Promise<unknown> = Promise.resolve();
  function add<S extends Send>(item: Item & { send: S }, options: AddOptions = {}, onPhone = false): Promise<Added<S>> {
    const next = adding.then(() => (onPhone ? bringIn(item) : place(item, options.keep ?? 'phone')));
    adding = next.catch(() => undefined);
    return next.then(({ send, kept }) => {
      if (send.kind === 'tick') knowTap(memberId, send);
      tell({ type: 'changed' });
      return { send: send as S, kept };
    });
  }

  /** As in `put`, for outside the database: always a later time than the last tap on the same action. */
  function afterTheLast(item: Item): Item {
    const { send: made } = item;
    const others = [...outside().filter((i) => i.rev !== item.rev).map((i) => i.send), ...sentHere.map((x) => x.send)];
    const last = others.filter((x) => made.kind === 'tick' && x.kind === 'tick' && x.taskId === made.taskId && x.day === made.day);
    return { ...item, send: { ...made, madeAt: Math.max(made.madeAt, ...last.map((x) => x.madeAt + 1)) } };
  }

  /** What is only in memory, into localStorage if there is room by now. Throws when there isn't. */
  function memoryAside(): void {
    for (const { why, ...m } of memory.slice()) {
      if (why === 'asked') continue;
      putAside(memberId, m);
      memory = memory.filter((x) => x.rev !== m.rev);
    }
  }

  /** It's in localStorage: moves it into the database. If that doesn't work it is safe where it is, and goes from there. */
  async function bringIn(item: Item): Promise<{ send: Send; kept: Kept }> {
    if (isCleared()) {
      quiet(() => dropOld(memberId, new Set([item.rev])));
      return { send: item.send, kept: { on: 'memory', why: 'blocked' } };
    }
    placing.add(item.rev);
    try {
      const [finish, row] = await run('readwrite', async (t) => [await bringOver(t), (await ask(t.sends.index('rev').get(item.rev))) as SendRow | undefined] as const);
      finish();
      return { send: row?.send ?? item.send, kept: { on: 'phone' } };
    } catch {
      quiet(memoryAside);
      const later = afterTheLast(item);
      if (later.send.madeAt > item.send.madeAt && !quiet(() => (putAside(memberId, later), true))) return { send: item.send, kept: { on: 'phone' } };
      return { send: later.send, kept: { on: 'phone' } };
    } finally {
      placing.delete(item.rev);
    }
  }

  async function place(item: Item, keep: 'phone' | 'memory'): Promise<{ send: Send; kept: Kept }> {
    const earlier = () => { memory = memory.filter((m) => m.refused || !sameEntryDay(m.send, item.send)); };
    if (ended) return { send: item.send, kept: { on: 'memory', why: 'blocked' } };
    if (keep === 'memory') {
      earlier();
      memory.push({ ...item, why: 'asked' });
      return { send: item.send, kept: { on: 'memory', why: 'asked' } };
    }
    const intoDatabase = async (makeRoom: boolean) => {
      const [written, finish] = await run('readwrite', async (t) => {
        if (makeRoom) await ask(t.copies.clear());
        const done = await bringOver(t);
        return [await put(t, item), done] as const;
      });
      finish();
      earlier();
      return { send: written.send, kept: { on: 'phone' } as const };
    };
    let full = false;
    try {
      return await intoDatabase(false);
    } catch (error) {
      full = isFull(error);
    }
    const late = afterTheLast(item);
    // localStorage has room of its own. What is in memory was first, so it goes first.
    try {
      memoryAside();
      putAside(memberId, late);
      earlier();
      return { send: late.send, kept: { on: 'phone' } };
    } catch (error) {
      full ||= isFull(error);
    }
    if (full) {
      try {
        return await intoDatabase(true);
      } catch {
        // Not even without the saved copies.
      }
    }
    earlier();
    const why = full ? 'full' : 'blocked';
    memory.push({ ...late, why });
    return { send: late.send, kept: { on: 'memory', why } };
  }

  // Reading -----------------------------------------------------------------------------------------------------------
  async function all(): Promise<{ waiting: Item[]; refused: Refused[] }> {
    let rows: Item[] = [];
    let refused: Refused[] = [];
    let days: DayRow[] = [];
    try {
      [rows, refused, days] = await run('readonly', async (t) => {
        await lookUpMoved(t);
        return [(await ask(t.sends.getAll())) as SendRow[], (await ask(t.refused.getAll())) as Refused[], (await ask(t.days.getAll())) as DayRow[]];
      });
    } catch {
      // Only what is outside it, then.
    }
    const seen = new Set(rows.map((r) => r.rev));
    // The rules of `put`, for what a full phone doesn't let in: an older entry doesn't go after a newer one for that day.
    const more = outside().filter((i) => !seen.has(i.rev)).flatMap((i): Item[] => {
      const { send } = i;
      const day = send.kind === 'entry' && !i.refused ? days.find((d) => d.spaceId === send.spaceId && d.day === send.day) : undefined;
      if (!day) return [i];
      if (i.undated) return [{ ...i, refused: { reason: 'replaced', at: Date.now() } }];
      return send.madeAt < day.madeAt ? [] : [i];
    });
    return {
      waiting: [...rows, ...more.filter((i) => !i.refused)].filter((i) => !unwritten.has(i.rev) && !answered.has(i.rev)),
      refused: [...refused, ...more.flatMap((i) => (i.refused ? [{ send: i.send, reason: i.refused.reason, refusedAt: i.refused.at }] : []))],
    };
  }
  const inSpace = (spaceId?: string) => (send: Send) => spaceId === undefined || send.spaceId === null || send.spaceId === spaceId;

  // Settling ----------------------------------------------------------------------------------------------------------
  const settle: QueueStore['settle'] = async (item, outcome, at = Date.now()) => {
    const refused = outcome.status === 'refused' ? ({ send: item.send, reason: outcome.reason, refusedAt: at } satisfies Refused) : null;
    if (ended === 'cleared') return refused;
    const one = new Set([item.rev]);
    const told = unwritten.has(item.rev);
    if (outcome.status === 'unsure') {
      const tried: Item = { ...item, send: { ...item.send, attempts: item.send.attempts + 1 } };
      memory = memory.map((m) => (m.rev === item.rev ? { ...m, send: tried.send } : m));
      quiet(() => triedAside(memberId, item.rev));
      await run('readwrite', async (t) => {
        const row = (await ask(t.sends.index('rev').get(item.rev))) as SendRow | undefined;
        if (row) await ask(t.sends.put({ ...row, send: { ...row.send, attempts: row.send.attempts + 1 } }));
      }).catch(() => undefined);
      return null;
    }

    // First from outside the database: from here on nothing can bring it over again.
    const inMemory = memory.find((m) => m.rev === item.rev);
    memory = memory.filter((m) => m.rev !== item.rev);
    let wasOutside = Boolean(inMemory);
    unwritten.set(item.rev, { item, outcome, at });
    answered.add(item.rev);
    quiet(() => channel?.postMessage({ type: 'answered', rev: item.rev }));
    // A shared phone: its words go nowhere but memory, refused or not.
    const onlyHere = inMemory?.why === 'asked';
    try {
      // One write that takes the item's place, so a crash here can't lose what the answer was, or the words refused.
      if (!refused) wasOutside = noteSent(memberId, item, at, wasOutside && !onlyHere) || wasOutside;
      else {
        wasOutside ||= oldItems(memberId).some((i) => i.rev === item.rev);
        if (wasOutside && !onlyHere) putAside(memberId, { ...item, refused: { reason: refused.reason, at } });
      }
      if (wasOutside) tidyLater();
    } catch {
      // Not even the note fits. Taking it out needs no room.
      quiet(() => dropOld(memberId, one));
      wasOutside = true;
    }
    const writeDown = (makeRoom: boolean) =>
      run('readwrite', async (t) => {
        if (makeRoom) await ask(t.copies.clear());
        const row = (await ask(t.sends.index('rev').get(item.rev))) as SendRow | undefined;
        // Replaced by a newer version, or removed from the phone, while it was on its way: nothing to write down.
        if (!row && !wasOutside) return;
        if (row) await ask(t.sends.delete(row.seq!));
        // Another tab may be bringing it over from what it last saw of localStorage. The note stops it.
        if (wasOutside) await ask(t.moved.put({ at }, item.rev));
        await settleRow(t, item, row?.seq ?? null, refused, at);
        if (refused && !onlyHere) await ask(t.refused.put(refused));
      });
    /** With no room for even that: only take it off the queue, which needs none. What we knew of it is kept in this page. */
    let inDatabase = true;
    const onlyRemove = async () => {
      if (refused && !onlyHere) putAside(memberId, { ...item, refused: { reason: refused.reason, at } });
      // Kept until the database has it: what is older for that day must not go out after this.
      if (!refused && !onlyHere) quiet(() => noteSent(memberId, item, at, true));
      inDatabase = false;
      await run('readwrite', async (t) => {
        const row = (await ask(t.sends.index('rev').get(item.rev))) as SendRow | undefined;
        if (!row) return;
        await ask(t.sends.delete(row.seq!));
        const { send } = item;
        const key = send.kind === 'tick' ? [send.day, send.taskId] : [send.spaceId, send.day];
        const table = send.kind === 'tick' ? t.ticks : t.days;
        const known = (await ask(table.get(key))) as TickRow | DayRow | undefined;
        const its = send.kind === 'tick' ? (known as TickRow | undefined)?.waiting?.rev === item.rev : (known as DayRow | undefined)?.waiting === row.seq;
        if (its) await ask(table.delete(key));
      });
      if (!refused) sentHere.push({ send: item.send, at });
    };
    try {
      const ifFull = (next: () => Promise<void>) => (error: unknown) => (isFull(error) ? next() : Promise.reject(error));
      await writeDown(false).catch(ifFull(() => writeDown(true))).catch(ifFull(onlyRemove));
      unwritten.delete(item.rev);
      if (wasOutside && inDatabase) quiet(() => dropOld(memberId, one));
      if (refused && onlyHere) memory.push({ ...item, refused: { reason: refused.reason, at }, why: 'asked' });
    } catch {
      if (isCleared()) return refused;
      // The database can't say it has gone. If it was never in there, that's fine; if it was, `queue` tries again.
      if (wasOutside) {
        unwritten.delete(item.rev);
        if (refused) {
          const kept: Item = { ...item, refused: { reason: refused.reason, at } };
          if (onlyHere) memory.push({ ...kept, why: 'asked' });
          else if (quiet(() => (putAside(memberId, kept), true)) !== true) memory.push({ ...kept, why: 'blocked' });
        } else sentHere.push({ send: item.send, at });
      }
    }
    if (!told) tell(refused ? { type: 'refused', refused } : { type: 'sent', send: item.send, answer: outcome.status === 'sent' ? outcome.answer : undefined });
    tell({ type: 'changed' });
    return refused;
  };

  const settleRow = (t: Tables, { rev, send }: Item, seq: number | null, refused: Refused | null, at: number) =>
    send.kind === 'tick' ? settleTick(t, rev, send, refused, at) : settleDay(t, send, seq, refused, at);
  async function settleTick(t: Tables, rev: string, send: Pick<TickSend, 'day' | 'taskId' | 'done' | 'madeAt' | 'spaceId'>, refused: Refused | null, at: number) {
    const old = (await ask(t.ticks.get([send.day, send.taskId]))) as TickRow | undefined;
    const waiting = old?.waiting?.rev === rev ? null : (old?.waiting ?? null);
    const sent = refused || (old?.sent && old.sent.madeAt > send.madeAt) ? (old?.sent ?? null) : { done: send.done, madeAt: send.madeAt, at };
    if (waiting || sent) await ask(t.ticks.put({ day: send.day, taskId: send.taskId, spaceId: send.spaceId ?? old?.spaceId ?? null, waiting, sent } satisfies TickRow));
    else await ask(t.ticks.delete([send.day, send.taskId]));
  }

  async function settleDay(t: Tables, send: EntrySend, seq: number | null, refused: Refused | null, at: number) {
    const key = [send.spaceId, send.day];
    const old = (await ask(t.days.get(key))) as DayRow | undefined;
    const waiting = old?.waiting != null && old.waiting === seq ? null : (old?.waiting ?? null);
    const sentAt = refused ? (old?.sentAt ?? null) : at;
    if (waiting !== null || sentAt !== null) await ask(t.days.put({ spaceId: send.spaceId, day: send.day, waiting, sentAt, madeAt: Math.max(send.madeAt, old?.madeAt ?? 0) } satisfies DayRow));
    else await ask(t.days.delete(key));
  }

  const store: QueueStore = {
    memberId,

    addTick(spaceId, { taskId, day, done }, options) {
      const now = options?.now ?? new Date();
      const inMemory = (): TickSend => ({ kind: 'tick', id: newId(), spaceId, day, taskId, done, madeAt: now.getTime(), attempts: 0 });
      const { send, onPhone } = options?.made ?? (ended || options?.keep === 'memory' ? { send: inMemory(), onPhone: false } : madeTick(memberId, spaceId, { taskId, day, done }, now));
      return add({ rev: send.id, send }, options, onPhone);
    },
    addEntry(entry, options) {
      const id = entry.client_id ?? newId();
      const send: EntrySend = { kind: 'entry', id, spaceId: entry.space_id, day: entry.day, entry: { ...entry, client_id: id }, madeAt: (options?.now ?? new Date()).getTime(), attempts: 0 };
      return add({ rev: newId(), send }, options);
    },

    async ticksFor(spaceId, day, readAt) {
      const out = new Map<string, boolean>();
      const isNew = (at: number) => readAt !== undefined && at >= readAt;
      const rows = await run('readonly', async (t) => {
        await lookUpMoved(t);
        return (await ask(t.ticks.index('day').getAll(day))) as TickRow[];
      }).catch(() => []);
      for (const r of rows) {
        if (r.spaceId !== null && r.spaceId !== spaceId) continue;
        if (r.waiting && !unwritten.has(r.waiting.rev)) out.set(r.taskId, r.waiting.done);
        else if (r.sent && isNew(r.sent.at)) out.set(r.taskId, r.sent.done);
      }
      const show = (send: Send) => {
        if (send.kind === 'tick' && send.day === day && (send.spaceId === null || send.spaceId === spaceId)) out.set(send.taskId, send.done);
      };
      for (const { item, outcome, at } of unwritten.values()) if (outcome.status === 'sent' && isNew(at)) show(item.send);
      for (const { send, at } of sentHere) if (isNew(at)) show(send);
      const inside = new Set(rows.map((r) => r.waiting?.rev));
      for (const i of outside().sort((x, y) => x.send.madeAt - y.send.madeAt)) if (!i.refused && !inside.has(i.rev)) show(i.send);
      return out;
    },
    async isClosed(spaceId, day) {
      const isIt = (send: Send) => send.kind === 'entry' && send.spaceId === spaceId && send.day === day;
      if (outside().some((i) => !i.refused && isIt(i.send)) || sentHere.some((x) => isIt(x.send))) return true;
      return run('readonly', async (t) => (await ask(t.days.getKey([spaceId, day]))) !== undefined).catch(() => false);
    },

    async waiting(spaceId) {
      const { waiting } = await all();
      const only = new Set(memory.map((m) => m.rev));
      return waiting.map((i): Send => (only.has(i.rev) ? { ...i.send, inMemory: true } : i.send)).filter(inSpace(spaceId));
    },
    async refused(spaceId) {
      return (await all()).refused.filter((r) => inSpace(spaceId)(r.send));
    },
    async dismissRefused(id) {
      const revs = new Set(outside().filter((i) => i.refused && i.send.id === id).map((i) => i.rev));
      memory = memory.filter((m) => !revs.has(m.rev));
      quiet(() => dropOld(memberId, revs));
      await run('readwrite', async (t) => void (await ask(t.refused.delete(id)))).catch(() => undefined);
      tell({ type: 'changed' });
    },

    unclaimed: async () => (ended ? [] : unclaimedEntries()),
    async claim(id) {
      if (ended || !claimOld(memberId, id)) return;
      await run('readwrite', bringOver).then((finish) => finish(), () => undefined);
      tell({ type: 'changed' });
    },
    async discardUnclaimed(id) {
      if (ended) return;
      discardOld(id);
      tell({ type: 'changed' });
    },

    async saveCopy(spaceId, name, value, readAt) {
      try {
        await run('readwrite', async (t) => {
          const old = (await ask(t.copies.get(copyKey(spaceId, name)))) as SavedCopy<unknown> | undefined;
          if (!old || old.readAt <= readAt) await ask(t.copies.put({ value, readAt } satisfies SavedCopy<unknown>, copyKey(spaceId, name)));
        });
        tell({ type: 'changed' });
        return true;
      } catch {
        return false;
      }
    },
    copy: <T,>(spaceId: string | null, name: string) =>
      run('readonly', async (t) => ((await ask(t.copies.get(copyKey(spaceId, name)))) as SavedCopy<T> | undefined) ?? null).catch(() => null),
    async removeCopy(spaceId, name) {
      await run('readwrite', async (t) => void (await ask(t.copies.delete(copyKey(spaceId, name))))).catch(() => undefined);
      tell({ type: 'changed' });
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async clear() {
      if (ended === 'closed') return (await openQueueStore(memberId)).clear();
      if (ended) return;
      await adding;
      memory = [];
      removeOld(memberId);
      // Emptied first: that always works, and at once. Removing the database itself waits for other tabs to let go.
      await run('readwrite', async (t) => {
        for (const table of Object.values(t)) await ask(table.clear());
      }).catch(async (error: unknown) => {
        // Not opened: blocked, so nothing was ever stored, or not answering, and then it must not pass for removed.
        if (!(error instanceof NoDatabase)) throw error;
        await removeDb(dbName(memberId));
      });
      tell({ type: 'cleared' });
      end('cleared');
      channel?.close();
      void removeDb(dbName(memberId)).catch(() => undefined);
    },
    close() {
      end('closed');
      channel?.close();
    },

    async queue() {
      for (const { item, outcome, at } of [...unwritten.values()]) await settle(item, outcome, at);
      await run('readwrite', bringOver).then((finish) => finish(), () => undefined);
      return (await all()).waiting;
    },
    async stillWaiting(rev) {
      if (unwritten.has(rev) || answered.has(rev) || ended === 'cleared') return false;
      if (outside().some((i) => i.rev === rev && !i.refused)) return true;
      return run('readonly', async (t) => (await ask(t.sends.index('rev').getKey(rev))) !== undefined).catch(() => false);
    },
    isOutside: (rev) => outside().some((i) => i.rev === rev),
    settle,
    async lease(owner, ms) {
      const now = Date.now();
      return run('readwrite', async (t) => {
        const held = (await ask(t.meta.get('sending'))) as { owner: string; until: number } | undefined;
        // One that ends further off than any lease can is from a clock that has since been put back.
        if (held && held.owner !== owner && (!ms || (held.until > now && held.until <= now + ms))) return false;
        // Giving it back needs no room.
        if (ms) await ask(t.meta.put({ owner, until: now + ms }, 'sending'));
        else await ask(t.meta.delete('sending'));
        return true;
      }).catch(() => true);
    },
  };

  // Opening: bring over what the old queues hold, and forget what no longer has a use.
  const before = Date.now() - REMEMBER_DAYS * DAY_MS;
  const oldestDay = new Date(before).toISOString().slice(0, 10);
  await run('readwrite', async (t) => {
    const finish = await bringOver(t);
    for (const row of (await ask(t.ticks.getAll())) as TickRow[]) if (!row.waiting && row.day < oldestDay) await ask(t.ticks.delete([row.day, row.taskId]));
    for (const row of (await ask(t.days.getAll())) as DayRow[]) if (row.waiting === null && row.day < oldestDay) await ask(t.days.delete([row.spaceId, row.day]));
    const [keys, notes] = [await ask(t.moved.getAllKeys()), (await ask(t.moved.getAll())) as Array<{ at: number }>];
    for (const [i, key] of keys.entries()) if ((notes[i]?.at ?? 0) < before) await ask(t.moved.delete(key));
    return finish;
  }).then((finish) => finish(), () => undefined);
  return store;
}
