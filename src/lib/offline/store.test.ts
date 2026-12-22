import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalEntry } from '../journal';
import { dbName } from './db';
import { madeTick } from './oldQueues';
import { createSender, RETRY_MS } from './sender';
import { openQueueStore, type QueueStore } from './store';
import type { Outcome, Send, Transport } from './types';

/** The random operations and cut-offs run in a real browser: scripts/offline/proof.mjs. Here, one rule at a time. */

const TICKS = 'wmt.pending-ticks.v1';
const ENTRIES = 'wmt.pending-journal.v1';
const day = new Date().toISOString().slice(0, 10);
const open: QueueStore[] = [];
/** As after closing the app and opening it again: nothing in memory is left. */
async function reopen(member = 'amina'): Promise<QueueStore> {
  while (open.length) open.pop()!.close();
  const store = await openQueueStore(member);
  open.push(store);
  return store;
}
const entry = (reflection: string, more: Partial<JournalEntry> = {}) => ({ space_id: 's', day, mood: 4 as const, gratitude: '', reflection, prompt: '', share_with: [], ...more });
const words = (list: Send[]) => list.map((s) => (s.kind === 'entry' ? s.entry.reflection : `${s.taskId}:${s.done}`));
const oldTick = (id: string, userId = 'amina', more = {}) => ({ id, userId, taskId: `task-${id}`, day, done: true, tickedAt: new Date().toISOString(), ...more });

function server(answer: (send: Send) => Outcome | Promise<Outcome> = () => ({ status: 'sent' })) {
  const got: Send[] = [];
  const transport: Transport = async (_member, send) => {
    got.push(send);
    return answer(send);
  };
  return { got, transport };
}

const realOpen = IDBFactory.prototype.open;
const realPut = IDBObjectStore.prototype.put;
const realAdd = IDBObjectStore.prototype.add;
const realSetItem = Storage.prototype.setItem;
const blockDatabase = () => { IDBFactory.prototype.open = () => { throw new DOMException('no', 'SecurityError'); }; };
const fillDatabase = (table?: string) => {
  const full = (real: typeof realPut) => function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
    if (!table || this.name === table) throw new DOMException('full', 'QuotaExceededError');
    return real.apply(this, args);
  };
  IDBObjectStore.prototype.put = full(realPut);
  IDBObjectStore.prototype.add = full(realAdd);
};
const fillLocalStorage = () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; };
function mend() {
  IDBFactory.prototype.open = realOpen;
  IDBObjectStore.prototype.put = realPut;
  IDBObjectStore.prototype.add = realAdd;
  Storage.prototype.setItem = realSetItem;
}

beforeEach(() => {
  window.indexedDB = new IDBFactory();
  window.localStorage.clear();
});
afterEach(() => {
  mend();
  vi.useRealTimers();
  while (open.length) open.pop()!.close();
});

describe('OFFLINE-1: keeping', () => {
  it('a tick and its waiting send are there after the app is closed and opened', async () => {
    const { kept } = await (await reopen()).addTick('s', { taskId: 'a', day, done: true });
    expect(kept).toEqual({ on: 'phone' });
    const store = await reopen();
    expect(await store.ticksFor('s', day)).toEqual(new Map([['a', true]]));
    expect(words(await store.waiting())).toEqual(['a:true']);
  });

  it('both or neither: when the send can’t be written, the tick isn’t either', async () => {
    const store = await reopen();
    fillDatabase('ticks');
    fillLocalStorage();
    const { kept } = await store.addTick('s', { taskId: 'a', day, done: true });
    expect(kept).toEqual({ on: 'memory', why: 'full' });
    mend();
    const again = await reopen();
    expect(await again.waiting()).toEqual([]);
    expect((await again.ticksFor('s', day)).size).toBe(0);
  });

  it('members and Spaces are apart', async () => {
    const amina = await reopen('amina');
    await amina.addTick('s', { taskId: 'a', day, done: true });
    await amina.addTick('other', { taskId: 'b', day, done: true });
    await amina.addEntry(entry('private'));
    await amina.saveCopy('s', 'today', { hers: true }, 1);
    expect([...(await amina.ticksFor('s', day)).keys()]).toEqual(['a']);
    expect(words(await amina.waiting('other'))).toEqual(['b:true']);
    const zaynab = await reopen('zaynab');
    expect(await zaynab.waiting()).toEqual([]);
    expect((await zaynab.ticksFor('s', day)).size).toBe(0);
    expect(await zaynab.isClosed('s', day)).toBe(false);
    expect(await zaynab.copy('s', 'today')).toBeNull();
  });

  it('a later tap always has a later time, even when the phone’s clock was put back', async () => {
    const store = await reopen();
    const now = Date.now();
    await store.addTick('s', { taskId: 'a', day, done: true }, { now: new Date(now) });
    const { send } = await store.addTick('s', { taskId: 'a', day, done: false }, { now: new Date(now - 3_600_000) });
    expect(send.madeAt).toBe(now + 1);
    expect((await store.ticksFor('s', day)).get('a')).toBe(false);
  });

  it('a tap is on the phone before anything is waited for, and moves into the database', async () => {
    const store = await reopen();
    const adding = store.addTick('s', { taskId: 'a', day, done: true });
    // The page could go now.
    const written = Object.keys(localStorage).filter((k) => k.startsWith('wmt.offline-item:amina:'));
    expect(written).toHaveLength(1);
    const { send, kept } = await adding;
    expect(written[0]).toContain(send.id);
    expect(kept).toEqual({ on: 'phone' });
    expect(Object.keys(localStorage).filter((k) => k.startsWith('wmt.offline-item'))).toEqual([]);
    expect(words(await (await reopen()).waiting())).toEqual(['a:true']);
  });

  it('a tap made before the store is open goes once, also when it was sent before the store heard of it', async () => {
    const { got, transport } = server();
    const tick = { taskId: 'a', day, done: true };
    const made = madeTick('amina', 's', tick);
    const store = await reopen(); // Brings it over by itself.
    expect(words(await store.waiting())).toEqual(['a:true']);
    await createSender(store, transport).flush();
    await store.addTick('s', tick, { made });
    expect(await store.waiting()).toEqual([]);
    await createSender(store, transport).flush();
    expect(got.map((s) => s.id)).toEqual([made.send.id]);
    expect((await store.ticksFor('s', day, 0)).get('a')).toBe(true);
  });

  it('two taps in the same moment: the last one counts', async () => {
    const now = new Date();
    const first = madeTick('amina', 's', { taskId: 'a', day, done: true }, now);
    const last = madeTick('amina', 's', { taskId: 'a', day, done: false }, now);
    expect(last.send.madeAt).toBeGreaterThan(first.send.madeAt);
    const store = await reopen();
    expect(words(await store.waiting())).toEqual(['a:true', 'a:false']);
    expect((await store.ticksFor('s', day)).get('a')).toBe(false);
  });

  it('a killed browser brings back a tick that was sent, and the phone is full: it isn’t shown or sent again', async () => {
    const store = await reopen();
    const adding = store.addTick('s', { taskId: 'a', day, done: true });
    const before = { ...localStorage };
    await adding;
    await createSender(store, server().transport).flush();
    await store.addTick('s', { taskId: 'a', day, done: false });
    await createSender(store, server().transport).flush();
    for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
    // With another tick to move, for which there is no room: then nothing can be moved.
    madeTick('amina', 's', { taskId: 'b', day, done: true });
    fillDatabase();
    const { got, transport } = server();
    const after = await reopen();
    expect((await after.ticksFor('s', day, 0)).get('a')).toBe(false);
    expect(words(await after.waiting())).toEqual(['b:true']);
    await createSender(after, transport).flush();
    expect(words(got)).toEqual(['b:true']);
  });

  it('no database: a tap that fits in localStorage is still later than one that is only in memory', async () => {
    blockDatabase();
    const store = await reopen();
    const now = Date.now();
    fillLocalStorage();
    const first = await store.addTick('s', { taskId: 'a', day, done: true }, { now: new Date(now) });
    expect(first.kept.on).toBe('memory');
    Storage.prototype.setItem = realSetItem;
    const last = await store.addTick('s', { taskId: 'a', day, done: false }, { now: new Date(now - 1000) });
    expect(last.kept.on).toBe('phone');
    expect((await store.waiting()).map((s) => [s.kind === 'tick' && s.done, s.madeAt])).toContainEqual([false, now + 1]);
    expect((await store.ticksFor('s', day)).get('a')).toBe(false);
  });

  it('taps in one moment on a full phone: the last one counts, though the first is in the database and the last isn’t', async () => {
    const store = await reopen();
    const now = new Date();
    for (const done of [true, false, true]) await store.addTick('s', { taskId: 'a', day, done }, { now });
    fillDatabase();
    const { send } = await store.addTick('s', { taskId: 'a', day, done: false }, { now });
    const sent = await store.waiting();
    expect(sent.map((s) => s.madeAt)).toEqual([...sent.map((s) => s.madeAt)].sort((x, y) => x - y));
    expect(new Set(sent.map((s) => s.madeAt)).size).toBe(4);
    expect(sent.at(-1)?.id).toBe(send.id);
  });

  it('a tap as the data comes off the phone leaves nothing behind', async () => {
    const store = await reopen();
    const clearing = store.clear();
    const made = madeTick('amina', 's', { taskId: 'a', day, done: true });
    await clearing;
    await store.addTick('s', { taskId: 'a', day, done: true }, { made });
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('one entry a day: a later one takes the earlier one’s place, and keeps its id', async () => {
    const store = await reopen();
    const first = await store.addEntry(entry('first'));
    const second = await store.addEntry(entry('second'));
    expect(second.send.id).toBe(first.send.id);
    expect(words(await store.waiting())).toEqual(['second']);
    expect(await store.isClosed('s', day)).toBe(true);
  });

  it('blocked: it goes to localStorage, and into the database in the same order once that works', async () => {
    blockDatabase();
    const store = await reopen();
    expect((await store.addTick('s', { taskId: 'a', day, done: true })).kept).toEqual({ on: 'phone' });
    await store.addTick('s', { taskId: 'a', day, done: false });
    await store.addEntry(entry('words'));
    expect((await store.ticksFor('s', day)).get('a')).toBe(false);
    mend();
    const later = await reopen();
    expect(words(await later.waiting())).toEqual(['a:true', 'a:false', 'words']);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('wmt.offline-item'))).toEqual([]);
  });

  it('full: saved copies make room for what the member did', async () => {
    const store = await reopen();
    await store.saveCopy('s', 'today', 'big', 1);
    fillLocalStorage();
    const add = IDBObjectStore.prototype.add;
    let copies = 1;
    IDBObjectStore.prototype.add = function (...args) {
      if (copies) throw new DOMException('full', 'QuotaExceededError');
      return add.apply(this, args);
    };
    const clear = IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear = function () {
      if (this.name === 'copies') copies = 0;
      return clear.call(this);
    };
    const { kept } = await store.addTick('s', { taskId: 'a', day, done: true });
    IDBObjectStore.prototype.clear = clear;
    expect(kept).toEqual({ on: 'phone' });
    expect(await store.copy('s', 'today')).toBeNull();
  });

  it('nowhere to put it: says so, still shows it and still sends it', async () => {
    blockDatabase();
    fillLocalStorage();
    const store = await reopen();
    expect((await store.addTick('s', { taskId: 'a', day, done: true })).kept).toEqual({ on: 'memory', why: 'full' });
    expect((await store.ticksFor('s', day)).get('a')).toBe(true);
    expect(await store.waiting()).toMatchObject([{ inMemory: true }]);
    const { got, transport } = server();
    expect(await createSender(store, transport).flush()).toMatchObject({ waiting: 0 });
    expect(got[0]).not.toHaveProperty('inMemory');
    expect(got).toHaveLength(1);
  });

  it('a shared phone: journal text asked to stay in memory never touches the phone, refused or not', async () => {
    const store = await reopen();
    expect((await store.addEntry(entry('secret'), { keep: 'memory' })).kept).toEqual({ on: 'memory', why: 'asked' });
    await store.addTick('s', { taskId: 'a', day, done: true });
    await createSender(store, server((s) => (s.kind === 'entry' ? { status: 'refused', reason: 'day_out_of_range' } : { status: 'sent' })).transport).flush();
    expect(await store.refused()).toMatchObject([{ reason: 'day_out_of_range' }]);
    const later = await reopen();
    expect(await later.refused()).toEqual([]);
    expect(JSON.stringify({ ...localStorage })).not.toContain('secret');
  });
});

describe('OFFLINE-1: moving the old queues', () => {
  it('brings over this member’s ticks and leaves another’s', async () => {
    localStorage.setItem(TICKS, JSON.stringify([oldTick('1'), oldTick('2', 'zaynab'), oldTick('3')]));
    const store = await reopen();
    expect((await store.waiting()).map((s) => s.id)).toEqual(['1', '3']);
    expect([...(await store.ticksFor('any', day)).keys()]).toEqual(['task-1', 'task-3']);
    const zaynab = await reopen('zaynab');
    expect((await zaynab.waiting()).map((s) => s.id)).toEqual(['2']);
  });

  it('cut off after the write and before the old queue is emptied: nothing moves or goes twice', async () => {
    const before = JSON.stringify([oldTick('1')]);
    localStorage.setItem(TICKS, before);
    const { got, transport } = server();
    await createSender(await reopen(), transport).flush();
    localStorage.clear();
    localStorage.setItem(TICKS, before);
    const store = await reopen();
    expect(await store.waiting()).toEqual([]);
    await createSender(store, transport).flush();
    expect(got).toHaveLength(1);
  });

  it('a crash brings back work that was sent long ago: it doesn’t win over what came after', async () => {
    blockDatabase();
    const blocked = await reopen();
    await blocked.addTick('s', { taskId: 'a', day, done: true });
    await blocked.addEntry(entry('older'));
    const before = { ...localStorage };
    await createSender(blocked, server().transport).flush();
    localStorage.clear();
    mend();
    await new Promise((r) => setTimeout(r, 5));
    const store = await reopen();
    const { send } = await store.addTick('s', { taskId: 'a', day, done: false });
    await store.addEntry(entry('newer'));
    await createSender(store, server().transport).flush();
    for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
    const { got, transport } = server();
    const after = await reopen();
    expect((await after.ticksFor('s', day, 0)).get('a')).toBe(false);
    await createSender(after, transport).flush();
    expect(got.filter((s) => s.kind === 'entry')).toEqual([]);
    expect(got.every((s) => s.madeAt < send.madeAt)).toBe(true);
    expect((await after.ticksFor('s', day, 0)).get('a')).toBe(false);
  });

  it('empties the old queue a little later, without what an older page added meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true });
    localStorage.setItem(TICKS, JSON.stringify([oldTick('1')]));
    await reopen();
    localStorage.setItem(TICKS, JSON.stringify([oldTick('1'), oldTick('2')]));
    await vi.advanceTimersByTimeAsync(3500);
    expect((JSON.parse(localStorage.getItem(TICKS) ?? '[]') as Array<{ id: string }>).map((t) => t.id)).toEqual(['2']);
  });

  it('what it can’t read stays where it is', async () => {
    localStorage.setItem(TICKS, JSON.stringify([{ id: 'odd' }, oldTick('1')]));
    const store = await reopen();
    expect((await store.waiting()).map((s) => s.id)).toEqual(['1']);
    expect(localStorage.getItem(TICKS)).toContain('odd');
  });

  it('an entry that doesn’t say whose it is: shown by its day only, sent once claimed', async () => {
    localStorage.setItem(ENTRIES, JSON.stringify([{ ...entry('whose?'), client_id: 'c1' }]));
    const store = await reopen();
    expect(await store.waiting()).toEqual([]);
    expect(await store.unclaimed()).toEqual([{ id: 'c1', spaceId: 's', day }]);
    await store.claim('c1');
    expect(words(await store.waiting())).toEqual(['whose?']);
    expect(await store.unclaimed()).toEqual([]);
  });

  it('claimed after the member closed that day again: kept to read, never sent over the newer one', async () => {
    localStorage.setItem(ENTRIES, JSON.stringify([{ ...entry('old words'), client_id: 'c1' }]));
    const store = await reopen();
    await store.addEntry(entry('new words'));
    await store.claim('c1');
    expect(words(await store.waiting())).toEqual(['new words']);
    expect(await store.refused()).toMatchObject([{ reason: 'replaced', send: { entry: { reflection: 'old words' } } }]);
  });

  it('“not mine” removes it', async () => {
    localStorage.setItem(ENTRIES, JSON.stringify([{ ...entry('whose?'), client_id: 'c1' }]));
    const store = await reopen();
    await store.discardUnclaimed('c1');
    expect(localStorage.getItem(ENTRIES)).toBeNull();
  });
});

describe('OFFLINE-1: sending', () => {
  it('in the order it was done, once each', async () => {
    const store = await reopen();
    for (const taskId of ['c', 'a', 'b']) await store.addTick('s', { taskId, day, done: true });
    const { got, transport } = server();
    const report = await createSender(store, transport).flush();
    expect(words(got)).toEqual(['c:true', 'a:true', 'b:true']);
    expect(report).toMatchObject({ stopped: null, waiting: 0 });
    await createSender(store, transport).flush();
    expect(got).toHaveLength(3);
  });

  it.each([['with Web Locks', undefined], ['without', null]] as const)('two tabs at once: each change goes once (%s)', async (_name, none) => {
    const store = await reopen();
    for (let i = 0; i < 20; i += 1) await store.addTick('s', { taskId: `t${i}`, day, done: true });
    const { got, transport } = server(async () => {
      await new Promise((r) => setTimeout(r, 1));
      return { status: 'sent' };
    });
    let last: Promise<unknown> = Promise.resolve();
    const locks = none === null ? null : { request: (_n: string, work: () => Promise<unknown>) => (last = last.then(work, work)) };
    const tabs = [1, 2].map(() => createSender(store, transport, { locks: locks as never }));
    await Promise.all(tabs.map((t) => t.flush()));
    expect(new Set(got.map((s) => s.id)).size).toBe(20);
    expect(got).toHaveLength(20);
  });

  it('no connection: stops at once, and goes again under the same id', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    await store.addTick('s', { taskId: 'b', day, done: true });
    let on = false;
    const { got, transport } = server(() => (on ? { status: 'sent' } : { status: 'offline' }));
    const sender = createSender(store, transport);
    expect(await sender.flush()).toMatchObject({ stopped: 'offline', waiting: 2 });
    expect(got).toHaveLength(1);
    on = true;
    expect(await sender.flush()).toMatchObject({ waiting: 0 });
    expect(got[1]?.id).toBe(got[0]?.id);
  });

  it('no answer in time counts as no connection, and the request is called off', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    let called = false;
    const never: Transport = (_m, _s, signal) => new Promise(() => signal.addEventListener('abort', () => { called = true; }));
    expect(await createSender(store, never, { sendMs: 20 }).flush()).toMatchObject({ stopped: 'offline', waiting: 1 });
    expect(called).toBe(true);
  });

  it('refused: off the queue, no longer shown as done, and kept with its reason until dismissed', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    await createSender(store, server(() => ({ status: 'refused', reason: 'day_locked' })).transport).flush();
    expect((await store.ticksFor('s', day, 0)).size).toBe(0);
    const later = await reopen();
    const [refused] = await later.refused();
    expect(refused).toMatchObject({ reason: 'day_locked', send: { taskId: 'a' } });
    await later.dismissRefused(refused!.send.id);
    expect(await later.refused()).toEqual([]);
  });

  it('one the server can’t make sense of doesn’t hold up the others, only what follows on the same action', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'odd', day, done: true });
    await store.addTick('s', { taskId: 'odd', day, done: false });
    await store.addTick('s', { taskId: 'fine', day, done: true });
    const { got, transport } = server((s) => (s.kind === 'tick' && s.taskId === 'odd' ? { status: 'unsure', message: '?' } : { status: 'sent' }));
    expect(await createSender(store, transport).flush()).toMatchObject({ stopped: null, waiting: 2 });
    expect(words(got)).toEqual(['odd:true', 'fine:true']);
    expect((await store.waiting())[0]?.attempts).toBe(1);
  });

  it('an entry edited while it is on its way: the new words go too', async () => {
    const store = await reopen();
    await store.addEntry(entry('first'));
    const { got, transport } = server(async () => {
      if (got.length === 1) await store.addEntry(entry('second'));
      return { status: 'sent' };
    });
    expect(await createSender(store, transport).flush()).toMatchObject({ waiting: 0 });
    expect(words(got)).toEqual(['first', 'second']);
  });

  it('a tick over 14 days old isn’t sent, as today, but the member can see it', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'long ago', day, done: true }, { now: new Date(Date.now() - 15 * 864e5) });
    const { got, transport } = server();
    await createSender(store, transport).flush();
    expect(got).toEqual([]);
    expect(await store.refused()).toMatchObject([{ reason: 'too_old' }]);
  });

  it('sent without the database: an older entry still in there doesn’t go out after it', async () => {
    const store = await reopen();
    await store.addEntry(entry('older'));
    blockDatabase();
    const { got, transport } = server();
    const blocked = await reopen();
    await blocked.addEntry(entry('newer'));
    await createSender(blocked, transport).flush();
    mend();
    await createSender(await reopen(), transport).flush();
    expect(words(got)).toEqual(['newer']);
  });

  it('blocked: an unclear answer for an entry leaves the one written meanwhile alone', async () => {
    blockDatabase();
    localStorage.setItem(ENTRIES, JSON.stringify([{ ...entry('first'), client_id: 'c1', user_id: 'amina' }]));
    const store = await reopen();
    let added = false;
    const { transport } = server(async () => {
      if (!added) await store.addEntry(entry('second'));
      added = true;
      return { status: 'unsure', message: '?' };
    });
    await createSender(store, transport).flush();
    expect(words(await store.waiting())).toEqual(['second']);
  });

  it('refused without the database: a copy still in there doesn’t go again', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    const [item] = await store.queue();
    blockDatabase();
    const blocked = await reopen();
    localStorage.setItem(`wmt.offline-item:amina:${item!.rev}`, JSON.stringify({ n: 1, item }));
    const { got, transport } = server(() => ({ status: 'refused', reason: 'day_locked' }));
    await createSender(blocked, transport).flush();
    mend();
    const after = await reopen();
    await createSender(after, transport).flush();
    expect(got).toHaveLength(1);
    expect(await after.refused()).toMatchObject([{ reason: 'day_locked' }]);
    expect((await after.ticksFor('s', day, 0)).size).toBe(0);
  });

  it('blocked: a crash right after the answer leaves the note that it was sent', async () => {
    blockDatabase();
    const store = await reopen();
    await store.addEntry(entry('words'));
    const seen: string[] = [];
    const real = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      seen.push(key);
      real.call(this, key);
    };
    await createSender(store, server().transport).flush();
    Storage.prototype.removeItem = real;
    expect(seen.filter((k) => k.startsWith('wmt.offline-item'))).toEqual([]);
    const note = Object.entries(localStorage).find(([k]) => k.startsWith('wmt.offline-item'))?.[1] as string;
    expect(note).toContain('"sent"');
    expect(note).not.toContain('words');
  });

  it('no room to note the answer: it still leaves the queue', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    const { got, transport } = server(() => {
      fillDatabase();
      return { status: 'sent' };
    });
    await createSender(store, transport).flush();
    mend();
    await createSender(await reopen(), transport).flush();
    expect(got).toHaveLength(1);
  });

  const older = () => localStorage.setItem(ENTRIES, JSON.stringify([{ ...entry('older'), client_id: 'c1', user_id: 'amina' }]));

  it('no room to note the answer: an older entry for that day still doesn’t go after it', async () => {
    const store = await reopen();
    await store.addEntry(entry('newer'));
    const { got, transport } = server(() => {
      fillDatabase();
      return { status: 'sent' };
    });
    await createSender(store, transport).flush();
    older();
    await createSender(await reopen(), transport).flush();
    mend();
    const after = await reopen();
    await createSender(after, transport).flush();
    expect(words(got)).toEqual(['newer']);
    expect(await after.refused()).toMatchObject([{ reason: 'replaced', send: { entry: { reflection: 'older' } } }]);
  });

  it('no room to move an old entry: it doesn’t go after what the phone knows was sent for that day', async () => {
    const store = await reopen();
    await store.addEntry(entry('newer'));
    const { got, transport } = server();
    await createSender(store, transport).flush();
    older();
    fillDatabase();
    const full = await reopen();
    await createSender(full, transport).flush();
    expect(words(got)).toEqual(['newer']);
    expect(await full.refused()).toMatchObject([{ reason: 'replaced' }]);
  });

  it('no room to note that it was refused: the member still sees it, also later', async () => {
    fillDatabase();
    const store = await reopen();
    await store.addEntry(entry('words'));
    const { got, transport } = server(() => ({ status: 'refused', reason: 'day_locked' }));
    await createSender(store, transport).flush();
    expect(await (await reopen()).refused()).toMatchObject([{ reason: 'day_locked' }]);
    mend();
    const after = await reopen();
    await createSender(after, transport).flush();
    expect(got).toHaveLength(1);
    expect(await after.refused()).toMatchObject([{ reason: 'day_locked', send: { entry: { reflection: 'words' } } }]);
  });
});

describe('OFFLINE-1: when it sends', () => {
  it('when opened, when the connection is back, when shown again, and by itself while something waits', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    let on = false;
    const { got, transport } = server(() => (on ? { status: 'sent' } : { status: 'offline' }));
    const until = (n: number) => vi.waitFor(() => expect(got).toHaveLength(n));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    const stop = createSender(store, transport).start();
    await until(1);
    window.dispatchEvent(new Event('online'));
    await until(2);
    document.dispatchEvent(new Event('visibilitychange'));
    await until(3);
    await vi.advanceTimersByTimeAsync(100);
    on = true;
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]!);
    await until(4);
    await vi.waitFor(async () => expect(await store.waiting()).toEqual([]));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    stop();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(got).toHaveLength(4);
  });
});

describe('OFFLINE-1: saved copies and leaving', () => {
  it('a tick sent after a copy was read shows on it; one the copy already has doesn’t', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    const before = Date.now() - 1;
    await createSender(store, server().transport).flush();
    expect((await store.ticksFor('s', day, before)).get('a')).toBe(true);
    expect((await store.ticksFor('s', day, Date.now() + 1)).size).toBe(0);
  });

  it('an older read never replaces a newer one', async () => {
    const store = await reopen();
    await store.saveCopy(null, 'profile', 'new', 20);
    await store.saveCopy(null, 'profile', 'old', 10);
    expect(await store.copy(null, 'profile')).toEqual({ value: 'new', readAt: 20 });
  });

  it('clear removes everything of this member’s, and nothing of another’s', async () => {
    localStorage.setItem(TICKS, JSON.stringify([oldTick('2', 'zaynab')]));
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    await store.addEntry(entry('private'));
    await store.saveCopy('s', 'today', 1, 1);
    const seen: string[] = [];
    store.subscribe((e) => seen.push(e.type));
    await store.clear();
    expect(seen).toContain('cleared');
    const after = await reopen();
    expect(await after.waiting()).toEqual([]);
    expect(await after.copy('s', 'today')).toBeNull();
    expect(await after.isClosed('s', day)).toBe(false);
    expect(localStorage.getItem(TICKS)).toContain('zaynab');
  });

  it('clear can be run again: on a closed store, after another, and when nothing is there', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    store.close();
    await store.clear();
    await store.clear();
    const after = await reopen();
    expect(await after.waiting()).toEqual([]);
    await after.clear();
  });

  it('a send on its way while the member leaves writes nothing back', async () => {
    const store = await reopen();
    await store.addTick('s', { taskId: 'a', day, done: true });
    await createSender(store, server(async () => {
      await store.clear();
      return { status: 'refused', reason: 'day_locked' };
    }).transport).flush();
    const after = await reopen();
    expect(await after.refused()).toEqual([]);
    expect(await after.waiting()).toEqual([]);
    expect(dbName('amina')).not.toBe(dbName('zaynab'));
  });
});
