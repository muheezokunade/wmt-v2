import { endsWithTheApp, savedUserId } from './auth/storage';
import type { JournalEntry } from './journal';
import { offlineOn, openOffline } from './offline';
import { supabase } from './supabase';

/**
 * What a member wrote on Close your day that isn't on the server yet: entries waiting to be sent, and one draft each.
 * JOURNAL-OWNER (#27, 22 Dec): each says whose it is. On a phone two members share, one's words are never shown to the
 * other or sent as the other's; they wait until their writer signs in again. The id stays on the phone.
 * Kept apart from journal.ts because signing out needs it, and that is in the app's first download.
 */

/**
 * user_id: absent on what was saved before owners were kept (settled once, below); null when that couldn't be settled,
 * because another member uses this phone too. Nobody is shown those, and they aren't sent.
 */
type Owned = { user_id?: string | null };
type Queued = JournalEntry & Owned;
type Draft = Partial<JournalEntry>;

const QUEUE = 'wmt.pending-journal.v1';
/** One draft for the whole phone, with no owner. No longer written. */
const OLD_DRAFT = 'wmt.journal-draft.v1';
/** Each member's own draft, by member id. */
const DRAFTS = 'wmt.journal-drafts.v2';

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked or full: the app carries on without a copy on this phone.
  }
}
const readQueue = () => {
  const list = read<Queued[]>(QUEUE, []);
  return Array.isArray(list) ? list : [];
};
const writeQueue = (list: Queued[]) => write(QUEUE, list.length ? list : null);
const readDrafts = () => read<Record<string, Draft>>(DRAFTS, {});
const writeDrafts = (drafts: Record<string, Draft>) => write(DRAFTS, Object.keys(drafts).length ? drafts : null);

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/** Keys that carry a member's id: placing actions, the weekly story and a Qur'an session. */
const NAMED_KEY = /^wmt\.(?:place-actions\.|weekly-story\.[^.]+\.|quran\.focus\.v1:[^:]+:)([^.:]+)/;

/** Does anything else saved on this phone name a member other than this one? */
function anotherMemberHere(userId: string): boolean {
  const named = new Set<string | null | undefined>(Object.keys(readDrafts()));
  for (const e of readQueue()) named.add(e.user_id);
  for (const t of read<Array<{ userId?: string }>>('wmt.pending-ticks.v1', [])) named.add(t.userId);
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) named.add(NAMED_KEY.exec(window.localStorage.key(i) ?? '')?.[1]);
  } catch {
    // Storage blocked: there's nothing saved here at all.
  }
  return [...named].some((id) => id && id !== 'undefined' && id !== userId);
}

/** Decides, once, whose the entries and the draft saved before owners were kept are. */
function settleOld(userId: string): void {
  const list = readQueue();
  const old = read<(Draft & Owned) | null>(OLD_DRAFT, null);
  const draftWaits = old !== null && old.user_id === undefined;
  if (!draftWaits && !list.some((e) => e.user_id === undefined)) return;
  const owner = anotherMemberHere(userId) ? null : userId;
  writeQueue(list.map((e) => (e.user_id === undefined ? { ...e, user_id: owner } : e)));
  if (!draftWaits) return;
  if (owner) {
    writeDrafts({ [owner]: old, ...readDrafts() });
    write(OLD_DRAFT, null);
  } else write(OLD_DRAFT, { ...old, user_id: null });
}

/**
 * OFFLINE-1: with it on, a phone that isn't the member's own never gets a draft. Only the open app has it, so it's still
 * there after a look at another screen, and gone after a refresh. Close your day says so.
 */
export const draftsStayOffPhone = () => offlineOn && endsWithTheApp();
let inThisApp: Record<string, Draft> = {};

/** This member's draft for a day, kept as they type. */
export function loadDraft(userId: string, day: string): Draft | null {
  settleOld(userId);
  const saved = readDrafts();
  const draft = (offlineOn && inThisApp[userId]) || saved[userId];
  if (draft && saved[userId] && draftsStayOffPhone()) saveDraft(userId, draft); // One from before: off the phone.
  return draft?.day === day ? draft : null;
}
/** Drafts for days gone by, anyone's, go at the same time: Close only ever opens the day in hand. */
export function saveDraft(userId: string, draft: Draft): void {
  const yesterday = draft.day ? new Date(Date.parse(`${draft.day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : '';
  const current = Object.entries(readDrafts()).filter(([, d]) => (d.day ?? '') >= yesterday);
  if (draftsStayOffPhone()) {
    inThisApp = { [userId]: draft };
    writeDrafts(Object.fromEntries(current.filter(([id]) => id !== userId)));
    return;
  }
  writeDrafts({ ...Object.fromEntries(current), [userId]: draft });
}
export function clearDraft(userId: string): void {
  settleOld(userId);
  const rest = readDrafts();
  delete rest[userId];
  writeDrafts(rest);
  if (offlineOn) inThisApp = {};
}

/** Queues the entry (this member's latest per group and day wins, keeping its client id) and clears their draft. */
export function queueEntry(userId: string, entry: Omit<JournalEntry, 'client_id'> & { client_id?: string }): JournalEntry {
  settleOld(userId);
  const list = readQueue();
  const same = list.find((e) => e.user_id === userId && e.space_id === entry.space_id && e.day === entry.day);
  const full: JournalEntry = { ...entry, client_id: entry.client_id ?? same?.client_id ?? newId() };
  writeQueue([...list.filter((e) => e !== same), { ...full, user_id: userId }]);
  clearDraft(userId);
  return full;
}

/** This member's own entries that haven't been sent. */
export function pendingEntries(userId: string): JournalEntry[] {
  settleOld(userId);
  return readQueue().filter((e) => e.user_id === userId);
}

export type FlushedEntries = { sent: number; streak: number | null; offline: boolean; refused: number; refusedReason?: string };

/** One send at a time, so opening the app and closing a day at once don't send the same entry twice. */
let sending: Promise<unknown> = Promise.resolve();

/**
 * Sends this member's waiting entries. Stops at a connection problem, or when someone else has signed in; drops one the
 * database refuses. Returns the last gratitude streak.
 */
export function flushEntries(userId: string): Promise<FlushedEntries> {
  const run = sending.then(() => send(userId));
  sending = run.catch(() => undefined);
  return run;
}

async function send(userId: string): Promise<FlushedEntries> {
  const result: FlushedEntries = { sent: 0, streak: null, offline: false, refused: 0, refusedReason: undefined };
  for (const entry of pendingEntries(userId)) {
    if ((savedUserId() ?? userId) !== userId) {
      result.offline = true; // Another member has signed in since (in another tab, say): it goes when this one is back.
      break;
    }
    const p: Queued = { ...entry };
    delete p.user_id;
    let data: unknown = null;
    let error: { message: string } | null = null;
    try {
      ({ data, error } = await supabase().rpc('save_journal_entry', { p }));
    } catch (err) {
      error = { message: err instanceof Error ? err.message : 'offline' };
    }
    if (error) {
      const reason = /day_out_of_range|wrong_file|not_allowed/.exec(error.message)?.[0];
      // "Not allowed" to somebody signed out means "sign in", not "no": the entry waits.
      if (!reason || (reason === 'not_allowed' && savedUserId() !== userId)) {
        result.offline = true;
        break;
      }
      result.refused += 1;
      result.refusedReason = reason;
    } else {
      result.sent += 1;
      result.streak = typeof data === 'number' ? data : result.streak;
    }
    // Only this version of it: one written again meanwhile still has to go.
    const done = JSON.stringify(entry);
    writeQueue(readQueue().filter((e) => JSON.stringify(e) !== done));
  }
  return result;
}

/** How long signing out waits for what's still waiting to be sent. */
export const LAST_TRY_MS = 3000;

/** Before this member signs out: one try to send what they wrote. What can't go stays, for when they're back. */
export async function sendBeforeLeaving(userId: string): Promise<void> {
  if (!navigator.onLine) return;
  if (!offlineOn && pendingEntries(userId).length === 0) return;
  // OFFLINE-1: with it on, the ticks that wait go too.
  const lastTry = async (): Promise<unknown> => (offlineOn ? (await openOffline(userId)).sender.flush() : flushEntries(userId));
  let timer = 0;
  const enough = new Promise<void>((resolve) => { timer = window.setTimeout(resolve, LAST_TRY_MS); });
  await Promise.race([lastTry().then(() => undefined, () => undefined), enough]);
  window.clearTimeout(timer);
}
