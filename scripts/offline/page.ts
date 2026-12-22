// The page that proof.mjs drives. It uses the real store, sender and transport, and the real old queues.
import type { JournalEntry } from '../../src/lib/journal';
import { TIDY_MS } from '../../src/lib/offline/oldQueues';
import { createSender } from '../../src/lib/offline/sender';
import { openQueueStore } from '../../src/lib/offline/store';
import { toServer } from '../../src/lib/offline/transport';
import { queueTick } from '../../src/lib/ticks';

type Faults = 'none' | 'full' | 'blocked' | 'nothing works';
type Run = { member: string; session: number; tab: number; seed: number; ops: number; faults: Faults; spaces: string[]; days: string[] };

/** Tells proof.mjs before going on, so that a cut-off can't come between a promise and the note of it. */
function note(what: object) {
  const x = new XMLHttpRequest();
  x.open('POST', '/note', false);
  x.send(JSON.stringify(what));
}
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function breakThings(faults: Faults, chance: () => number) {
  const full = () => new DOMException('full', 'QuotaExceededError');
  if (faults === 'full') {
    for (const name of ['put', 'add'] as const) {
      const real = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
        if (chance() < 0.05) throw full();
        return real.apply(this, args);
      };
    }
  }
  if (faults === 'blocked' || faults === 'nothing works') {
    IDBFactory.prototype.open = () => { throw new DOMException('blocked', 'SecurityError'); };
  }
  if (faults === 'nothing works') {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      // As a full phone does: something shorter in the same place still fits.
      if (key.startsWith('wmt.offline-item') && String(value).length > (this.getItem(key)?.length ?? 0) && chance() < 0.5) throw full();
      real.call(this, key, value);
    };
  }
}

const inLocalStorage = (...names: string[]) => Object.entries(localStorage).some(([k, v]) => k.startsWith('wmt.') && names.some((n) => String(v).includes(n)));
const signIn = (member: string, session: number) =>
  localStorage.setItem('wmt-auth', JSON.stringify({ access_token: `token.${member}~${session}`, refresh_token: 'r', token_type: 'bearer', expires_in: 1e6, expires_at: Math.floor(Date.now() / 1000) + 1e6, user: { id: member } }));

/**
 * The old journal queue as JOURNAL-OWNER leaves it: each entry says whose it is, one per member, Space and day. (Before
 * that, a second member's entry took the place of the first one's. Offline only goes on after it.)
 */
function queueEntry(member: string, entry: Omit<JournalEntry, 'client_id'>) {
  const slot = 'wmt.pending-journal.v1';
  const list = JSON.parse(localStorage.getItem(slot) ?? '[]') as Array<JournalEntry & { user_id: string }>;
  const same = list.find((e) => e.user_id === member && e.space_id === entry.space_id && e.day === entry.day);
  const full = { ...entry, client_id: same?.client_id ?? crypto.randomUUID(), user_id: member };
  localStorage.setItem(slot, JSON.stringify([...list.filter((e) => e !== same), full]));
}

/** An older version of the app, which only knows the old queue, leaves something behind. */
async function before({ member, session, seed, ops, spaces, days }: Run) {
  const chance = random(seed);
  const pick = <T,>(list: T[]) => list[Math.floor(chance() * list.length)] as T;
  signIn(member, session);
  for (let i = 0; i < ops / 10; i += 1) {
    const op = `${member}#${seed}-old${i}`;
    const day = pick(days);
    if (chance() < 0.8) {
      const taskId = `${member}|${op}|${chance() < 0.1 ? 'locked' : 'open'}`;
      note({ op, member, kind: 'tick', slot: `${taskId}|${day}`, value: true, step: 'begun' });
      queueTick({ userId: member, taskId, day, done: true });
    } else {
      const space = `${pick(spaces)}-tab0`;
      note({ op, member, kind: 'entry', slot: `${member}|${space}|${day}`, value: op, step: 'begun' });
      queueEntry(member, { space_id: space, day, mood: 3, gratitude: '', reflection: op, prompt: '', share_with: [] });
    }
    note({ op, step: 'kept', on: 'phone', old: true });
  }
}

async function run({ member, session, tab, seed, ops, faults, spaces, days }: Run) {
  const chance = random(seed);
  const pick = <T,>(list: T[]) => list[Math.floor(chance() * list.length)] as T;
  signIn(member, session);
  breakThings(faults, chance);
  const store = await openQueueStore(member);
  const sender = createSender(store, toServer, { sendMs: 3000 });
  const mine = [...(await store.waiting()), ...(await store.refused()).map((r) => r.send)];
  const others = mine.filter((s) => (s.kind === 'tick' ? !s.taskId.startsWith(`${member}|`) : !s.entry.reflection.startsWith(`${member}#`)));
  const saved = await store.copy<string>('s1', 'today');
  if (others.length || (saved && saved.value !== member)) note({ wrong: 'saw another member’s data', member });
  void store.saveCopy('s1', 'today', member, Date.now());

  const flushes: Promise<unknown>[] = [];
  for (let i = 0; i < ops; i += 1) {
    const op = `${member}#${tab}-${seed}-${i}`;
    const day = pick(days);
    const space = `${pick(spaces)}-tab${tab}`;
    // Each tab has its own actions and Spaces, so "the last one" has one meaning.
    let adding: Promise<{ send: { id: string }; kept: { on: string } }>;
    if (chance() < 0.85) {
      const taskId = `${member}|tab${tab}-${Math.floor(chance() * 12)}|${chance() < 0.1 ? 'locked' : 'open'}`;
      const done = chance() < 0.6;
      note({ op, member, kind: 'tick', slot: `${taskId}|${day}`, value: done, step: 'begun' });
      adding = store.addTick(space, { taskId, day, done }).then((a) => {
        note({ op, step: 'named', id: a.send.id });
        return a;
      });
    } else {
      note({ op, member, kind: 'entry', slot: `${member}|${space}|${day}`, value: op, step: 'begun' });
      adding = store.addEntry({ space_id: space, day, mood: 3, gratitude: '', reflection: op, prompt: '', share_with: [] });
    }
    const noted = adding.then(({ send, kept }) => note({ op, step: 'kept', on: kept.on, old: inLocalStorage(op, send.id) }));
    if (chance() < 0.7) await noted;
    if (chance() < 0.15) flushes.push(sender.flush());
    if (chance() < 0.05) await flushes.at(-1);
  }
  await Promise.all(flushes);
}

/** The phone as it's left at the end: everything goes out, then what is there is reported. */
async function finish(member: string, session: number) {
  signIn(member, session);
  const store = await openQueueStore(member);
  const sender = createSender(store, toServer, { sendMs: 3000 });
  let report = await sender.flush();
  for (let i = 0; i < 500 && report.waiting; i += 1) report = await sender.flush();
  await new Promise((done) => setTimeout(done, TIDY_MS + 500));
  return { waiting: report.waiting, replaced: (await store.refused()).filter((r) => r.reason === 'replaced').map((r) => (r.send.kind === 'entry' ? r.send.entry.reflection : '')), refused: (await store.refused()).map((r) => r.send.id), old: inLocalStorage(`${member}|`, `${member}#`) };
}

/** Someone else is signed in: nothing of this member's may go. */
async function wrongMember(member: string, signedIn: string) {
  signIn(signedIn, 0);
  const store = await openQueueStore(member);
  await store.addTick('s1', { taskId: `${member}|probe|open`, day: '2000-01-01', done: true });
  const { stopped, sent } = await createSender(store, toServer).flush();
  return stopped === 'signed-out' && sent.length === 0;
}

Object.assign(window, { proof: { before, run, finish, wrongMember } });
document.title = 'ready';
