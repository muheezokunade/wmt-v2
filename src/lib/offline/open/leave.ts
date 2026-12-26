import type { MemberStore } from '../types';
import type { OpenOffline } from './kit';
import { endPass, savedMember } from './pass';

/**
 * OFFLINE-5: signing out takes the member's data off the phone. It can be cut off anywhere (the app closed, the
 * battery), so what's left to do is noted first and finished the next time the app opens.
 */

/** What the app keeps in the browser about a member, besides the store. */
export const MEMBER_KEYS = [
  'wmt.excused-days', 'wmt.salah-note-seen', 'wmt.card-later',
  // Where she prays, and the times that follow from it.
  'wmt.prayer-times.v1', 'wmt.look.prayers',
  'wmt.space', 'wmt.onboarding-later', 'wmt-reader-hint',
  'wmt.community-session', 'wmt.lastScreen',
  // Added on main after 23 Dec: her kept voice note (src/lib/keptNote.ts), her goal drafts, and that she left a group.
  'wmt-voice', 'wmt.goal-drafts.v1', 'wmt.left_group',
] as const;
/** A Qur'an reading session, by group and member. */
export const FOCUS = 'wmt.quran.focus.v1:';
/** The same, with the member's id in the name: how each starts. */
export const NAMED_KEYS = ['wmt.place-actions.', 'wmt.weekly-story.', FOCUS] as const;
/** The ticks are in one list, with each member's id on them. */
export const PENDING_TICKS = 'wmt.pending-ticks.v1';
/** So are the journal entries (user_id, JOURNAL-OWNER #766), and the drafts are by member id. The old draft names nobody. */
export const PENDING_JOURNAL = 'wmt.pending-journal.v1';
export const DRAFTS = 'wmt.journal-drafts.v2';
export const OLD_DRAFT = 'wmt.journal-draft.v1';
export const SHARED_KEYS = [PENDING_TICKS, PENDING_JOURNAL, DRAFTS, OLD_DRAFT] as const;
/** About this phone or this visit, not about a member: these stay. leave.test.ts fails when a new key is in neither list. */
export const PHONE_KEYS = [
  'wmt.look', 'wmt-reader-theme', 'wmt-reader-bismillah', 'wmt.store.bag', 'wmt.friend', 'wmt.next', 'wmt.join', 'wmt.join-intent', 'wmt.join-email', 'wmt.bootRetries',
  'wmt.reloadedForNewVersion', 'wmt.sentrySeen', 'wmt:install-later', 'wmt.offline.pass', 'wmt.offline.members', 'wmt.offline.leaving',
  // The store's own (OFFLINE-1): its clear() removes this member's.
  'wmt.offline-item:', 'wmt-offline:', 'wmt-offline-send:',
  // The sign-in itself: src/lib/auth and the sign-in pages look after these.
  'wmt-auth', 'wmt.session_only', 'wmt.remember_until', 'wmt.google-sign-in-started', 'wmt.signin.email', 'wmt.signin.resend_at', 'wmt.signin.sends', 'wmt.signin.sent_at', 'wmt.signin.email_rest',
  // Added on main after 23 Dec, about the phone or the visit: the card's sky last picked, "WMT has moved here", the release
  // notes seen, and the reconnect page's own reload guard.
  'wmt.card-style', 'wmt.moved_here', 'wmt-release', 'wmt.reconnect-opened',
] as const;

const HERE = 'wmt.offline.members';
const LEAVING = 'wmt.offline.leaving';

function readList(key: string): string[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeList(key: string, list: string[]): void {
  try {
    if (list.length) window.localStorage.setItem(key, JSON.stringify(list));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage is blocked or full. Removing always works when reading does.
  }
}
const add = (key: string, id: string) => { const list = readList(key); if (!list.includes(id)) writeList(key, [...list, id]); };
const drop = (key: string, id: string) => writeList(key, readList(key).filter((x) => x !== id));

/** This member has a copy on this phone, so it can be found again once her sign-in is gone. */
export const noteMemberHere = (userId: string): void => add(HERE, userId);

/** Everything in the browser's own storage that is about this member. */
export function clearMemberKeys(userId: string): void {
  for (const kind of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = window[kind];
      const names = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '');
      for (const name of names) {
        const hers = (MEMBER_KEYS as readonly string[]).includes(name) || (NAMED_KEYS.some((key) => name.startsWith(key)) && name.split(/[.:]/).includes(userId));
        if (hers) storage.removeItem(name);
      }
    } catch {
      // Storage is blocked: nothing is kept in it.
    }
  }
  type Owned = { user_id?: string | null };
  change<Array<{ userId?: string }>>(PENDING_TICKS, (all) => all.filter((t) => t.userId !== userId));
  // With no owner noted (written before #766), journal.ts gives it to whoever is signed in if nothing else here names
  // another member, and what named this one has just been removed. null says it was asked and nobody could be named: it
  // stays, unshown and unsent, and never becomes the next member's.
  change<Owned[]>(PENDING_JOURNAL, (all) => all.filter((e) => e.user_id !== userId).map((e) => ({ ...e, user_id: e.user_id ?? null })));
  change<Owned>(OLD_DRAFT, (draft) => (draft.user_id === userId ? null : { ...draft, user_id: draft.user_id ?? null }));
  change<Record<string, unknown>>(DRAFTS, (all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== userId)));
}

/** Rewrites one stored list or object; an empty one is removed. What can't be read is left alone: it may be someone else's. */
function change<T extends object>(key: string, next: (now: T) => T | null): void {
  try {
    const now = JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null;
    if (!now) return;
    const then = next(now);
    if (then && Object.keys(then).length) window.localStorage.setItem(key, JSON.stringify(then));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage is blocked, or this isn't what it should be.
  }
}

/**
 * Signs out with `end` (this phone, or everywhere), then takes the member's data off the phone. If `end` fails she is
 * still signed in, so nothing is removed and the failure is passed on.
 */
export async function leavePhone(store: MemberStore, end: () => Promise<void>): Promise<void> {
  const userId = store.memberId;
  add(LEAVING, userId);
  try {
    await end();
  } catch (error) {
    drop(LEAVING, userId);
    throw error;
  }
  endPass();
  // At once, before anyone else can sign in: some of these don't say whose they are.
  clearMemberKeys(userId);
  await clear(store);
}

async function clear(store: MemberStore): Promise<void> {
  try {
    await store.clear();
  } catch {
    return; // Still noted: tried again the next time the app opens.
  }
  drop(LEAVING, store.memberId);
  drop(HERE, store.memberId);
}

let tidying: Promise<void> = Promise.resolve();
/**
 * Run when the app opens and whenever a sign-in ends, however it ended.
 * - A sign-out that was cut off is finished. If she's still signed in it never happened, and nothing is removed.
 * - Anyone else whose copies are here loses the copies: their sign-in was refused, or someone else signed in after them.
 *   Work the server doesn't have yet stays, and is sent when they sign in again; losing it needs their own yes.
 */
export function tidyPhone(open: OpenOffline): Promise<void> {
  tidying = tidying.then(() => tidy(open)).catch(() => undefined);
  return tidying;
}

async function tidy(open: OpenOffline): Promise<void> {
  const here = () => savedMember()?.id ?? null;
  for (const userId of readList(LEAVING)) {
    if (userId === here()) { drop(LEAVING, userId); continue; }
    // With someone else signed in by now, what doesn't say whose it is could be theirs.
    if (!here()) clearMemberKeys(userId);
    await clear((await open(userId)).store);
  }
  for (const userId of readList(HERE)) {
    if (userId === here()) continue;
    const [{ store }, { dropCopies }] = await Promise.all([open(userId), import('./copy')]);
    await dropCopies(store);
    drop(HERE, userId);
  }
}
