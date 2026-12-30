import { savedUserId } from './auth/storage';
import type { JournalEntry } from './journal';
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
/** False when the phone wouldn't take it: storage is blocked or full. */
function write(key: string, value: unknown): boolean {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // The app carries on without a copy on this phone.
  }
}
/** FULL-PHONE (NO-LIMITS): the waiting entries, when the phone has no room for them. Kept while the app is open, and still sent. */
let held: Queued[] | null = null;
const readQueue = () => {
  if (held) return held;
  const list = read<Queued[]>(QUEUE, []);
  return Array.isArray(list) ? list : [];
};
const writeQueue = (list: Queued[]) => {
  const kept = write(QUEUE, list.length ? list : null);
  held = kept ? null : list;
  return kept;
};
const readDrafts = () => read<Record<string, Draft>>(DRAFTS, {});
const writeDrafts = (drafts: Record<string, Draft>) => write(DRAFTS, Object.keys(drafts).length ? drafts : null);
/**
 * FULL-PHONE: each member's latest words when the phone had no room for them. While one is here, the draft on the phone is an
 * older, shorter one, so it's never the one shown again: closed a second time, it would go over the fuller entry.
 */
const newer = new Map<string, Draft>();
const sameWords = (a: Draft, b: Draft) => a.day === b.day && (a.mood ?? null) === (b.mood ?? null)
  && (a.gratitude ?? '').trim() === (b.gratitude ?? '').trim() && (a.reflection ?? '').trim() === (b.reflection ?? '').trim();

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

/** This member's draft for a day, kept as they type. */
export function loadDraft(userId: string, day: string): Draft | null {
  settleOld(userId);
  const draft = newer.get(userId) ?? readDrafts()[userId];
  return draft?.day === day ? draft : null;
}
/** Drafts for days gone by, anyone's, go at the same time: Close only ever opens the day in hand. */
export function saveDraft(userId: string, draft: Draft): void {
  const yesterday = draft.day ? new Date(Date.parse(`${draft.day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : '';
  const current = Object.entries(readDrafts()).filter(([, d]) => (d.day ?? '') >= yesterday);
  if (writeDrafts({ ...Object.fromEntries(current), [userId]: draft })) newer.delete(userId);
  else newer.set(userId, draft);
}
export function clearDraft(userId: string): void {
  settleOld(userId);
  newer.delete(userId);
  const rest = readDrafts();
  delete rest[userId];
  writeDrafts(rest);
}

/**
 * Queues the entry (this member's latest per group and day wins, keeping its client id) and clears their draft. The draft holds
 * the same words, so on a full phone it makes room first. If that isn't enough the draft goes back, in case the app is closed
 * before the entry goes; the entry is held while the app is open, and flushEntries says it isn't on the phone.
 */
export function queueEntry(userId: string, entry: Omit<JournalEntry, 'client_id'> & { client_id?: string }): JournalEntry {
  settleOld(userId);
  const list = readQueue();
  const same = list.find((e) => e.user_id === userId && e.space_id === entry.space_id && e.day === entry.day);
  const full: JournalEntry = { ...entry, client_id: entry.client_id ?? same?.client_id ?? newId() };
  const next = [...list.filter((e) => e !== same), { ...full, user_id: userId }];
  if (writeQueue(next)) clearDraft(userId);
  else {
    const drafts = readDrafts();
    clearDraft(userId);
    if (!writeQueue(next)) {
      writeDrafts(drafts);
      newer.set(userId, full);
    }
  }
  return full;
}

/** This member's own entries that haven't been sent. */
export function pendingEntries(userId: string): JournalEntry[] {
  settleOld(userId);
  return readQueue().filter((e) => e.user_id === userId);
}

/** unkept: something is still waiting, and only in memory: the phone had no room for it. Closing the app would lose it. */
export type FlushedEntries = { sent: number; streak: number | null; offline: boolean; refused: number; refusedReason?: string; unkept?: boolean };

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
      // Sent from memory: the older draft on the phone goes, and so do these words, unless more was typed since.
      const typed = newer.get(userId);
      if (typed?.day === entry.day) {
        clearDraft(userId);
        if (!sameWords(typed, entry)) newer.set(userId, typed);
      }
    }
    // Only this version of it: one written again meanwhile still has to go.
    const done = JSON.stringify(entry);
    writeQueue(readQueue().filter((e) => JSON.stringify(e) !== done));
  }
  if (held?.some((e) => e.user_id === userId)) result.unkept = true;
  return result;
}

/** How long signing out waits for what's still waiting to be sent. */
export const LAST_TRY_MS = 3000;

/** Before this member signs out: one try to send what they wrote. What can't go stays, for when they're back. */
export async function sendBeforeLeaving(userId: string): Promise<void> {
  if (!navigator.onLine || pendingEntries(userId).length === 0) return;
  let timer = 0;
  const enough = new Promise<void>((resolve) => { timer = window.setTimeout(resolve, LAST_TRY_MS); });
  await Promise.race([flushEntries(userId).then(() => undefined, () => undefined), enough]);
  window.clearTimeout(timer);
}
