import { supabase } from './supabase';
import { clearFriendCode, readFriendCode } from './friendCode';
import { isNetworkFailure } from './spaces';
import { dayKey } from './dayKey';

/**
 * JOIN-DIRECT (Reviewer, #27 22 Dec; Muheez: at launch "people can just sign up directly there and then continue their
 * life"). Once someone has saved a place on /join/2027, "Open the app" signs them in and puts them straight into WMT, with
 * no invite link: the database's join_open_season joins them to the one group whose season is open. The wish to join is
 * kept on the device, as the friend's code is, so it survives the Google redirect and an email code in another tab.
 */
const KEY = 'wmt.join-intent';
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const JOIN_SEASON = '2027';

export function keepJoinIntent(season = JOIN_SEASON, now = Date.now(), saved = false, gmail?: boolean) {
  try {
    // SIGNUP-NEXT: `saved` says the place was saved on this phone, and `gmail` whether its email was a Gmail address, yes or
    // no (Reviewer c844, 1). Never the address, no name: the same record as before, two flags more. Writing the wish again
    // (Continue with Google, Get a code, sign-in) keeps a place saved for the same season, with the day it was saved
    // (Reviewer 14:59, 1); "Save my place" in the app clears it first, because there she needs the form.
    let keep: { saved: true; savedAt: number; gmail?: boolean } | null = null;
    if (saved) keep = { saved: true, savedAt: now, ...(gmail === undefined ? {} : { gmail }) };
    else {
      const before = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as { season?: unknown; at?: unknown; savedAt?: unknown; saved?: unknown; gmail?: unknown } | null;
      if (before && before.season === season && before.saved === true) {
        const savedAt = typeof before.savedAt === 'number' ? before.savedAt : typeof before.at === 'number' ? before.at : now;
        keep = { saved: true, savedAt, ...(typeof before.gmail === 'boolean' ? { gmail: before.gmail } : {}) };
      }
    }
    window.localStorage.setItem(KEY, JSON.stringify({ season, at: now, ...(keep ?? {}) }));
  } catch {
    // Private mode: the "Join WMT 2027" button after sign-in does the same.
  }
}

/** The season she asked to join from this device, if it's under a week old. */
export function readJoinIntent(now = Date.now()): string | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as { season?: unknown; at?: unknown };
    if (typeof kept.season !== 'string' || !/^20\d{2}$/.test(kept.season) || typeof kept.at !== 'number' || now - kept.at > KEEP_MS) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return kept.season;
  } catch {
    return null;
  }
}

/**
 * SIGNUP-NEXT: a place saved on this phone today (Lagos), not yet joined. The Join page comes back to "Your place is saved"
 * after Google's back button or a restart, instead of the form.
 */
export function savedPlaceToday(now = Date.now()): string | null {
  return savedPlace(now)?.season ?? null;
}

/** The same, with whether its email was a Gmail address: null when that wasn't kept (Google first, as before). */
export function savedPlace(now = Date.now()): { season: string; gmail: boolean | null } | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw || !readJoinIntent(now)) return null;
    const kept = JSON.parse(raw) as { season?: string; at?: number; savedAt?: number; saved?: boolean; gmail?: unknown };
    const savedAt = typeof kept.savedAt === 'number' ? kept.savedAt : kept.at;
    if (kept.saved !== true || typeof savedAt !== 'number' || typeof kept.season !== 'string') return null;
    if (dayKey(savedAt, 'Africa/Lagos') !== dayKey(now, 'Africa/Lagos')) return null;
    return { season: kept.season, gmail: typeof kept.gmail === 'boolean' ? kept.gmail : null };
  } catch {
    return null;
  }
}

export function clearJoinIntent() {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing kept */ }
}

/**
 * #750 review: the email she is signed in with, kept for the Join form's Email box when she taps "Save my place". It stays
 * in this tab only (sessionStorage), never in the address bar or a log, and is cleared once the form has it.
 */
const EMAIL_KEY = 'wmt.join-email';
export function keepJoinEmail(email: string) {
  try { window.sessionStorage.setItem(EMAIL_KEY, email); } catch { /* she types it instead */ }
}
export function readJoinEmail(): string {
  try { return window.sessionStorage.getItem(EMAIL_KEY) ?? ''; } catch { return ''; }
}
export function clearJoinEmail() {
  try { window.sessionStorage.removeItem(EMAIL_KEY); } catch { /* nothing kept */ }
}

/**
 * WRONG-EMAIL (Muheez, 29 Dec): the email her place was saved with, for this tab only and through the trip to Google. If
 * another Google account comes back, the app names the right one instead of starting a second place.
 */
const PLACE_KEY = 'wmt.place-email';
export function keepPlaceEmail(email: string) {
  try { window.sessionStorage.setItem(PLACE_KEY, email); } catch { /* the screen still says which email has no place */ }
}
export function readPlaceEmail(): string {
  try { return window.sessionStorage.getItem(PLACE_KEY) ?? ''; } catch { return ''; }
}
export function clearPlaceEmail() {
  try { window.sessionStorage.removeItem(PLACE_KEY); } catch { /* nothing kept */ }
}

/** SIGNUP-NEXT: Google can sign in a Gmail address with no code; any other address gets its code first. */
export const isGmail = (email: string) => /@g(?:oogle)?mail\.com$/i.test(email.trim());

/** One mailbox, two spellings: Gmail ignores dots, and googlemail.com is gmail.com. Google may give back the other spelling. */
export function sameMailbox(a: string, b: string): boolean {
  const plain = (email: string) => {
    const [name = '', host = ''] = email.trim().toLowerCase().split('@');
    return /^g(?:oogle)?mail\.com$/.test(host) ? `${name.replace(/\./g, '')}@gmail.com` : `${name}@${host}`;
  };
  return plain(a) === plain(b);
}

/**
 * "Save your place first", naming the email she is signed in with, since many will have picked another Google account.
 * #750 UX pass: the point comes first, with the address on its own line, then what to do.
 */
export const PLACE_NEEDED_FOR = 'No place is saved for';
export const PLACE_NEEDED_NEXT = 'Save your place with this email. It takes a minute, and your family needs your WhatsApp number.';

export type JoinDirectFailure = 'season_unavailable' | 'place_needed' | 'other_account' | 'removed' | 'deactivated' | 'deletion_requested' | 'space_closed' | 'network' | 'unknown';
const FAILURES: JoinDirectFailure[] = ['season_unavailable', 'place_needed', 'other_account', 'removed', 'deactivated', 'deletion_requested', 'space_closed'];

export class JoinDirectError extends Error {
  readonly reason: JoinDirectFailure;
  constructor(reason: JoinDirectFailure) {
    super(reason);
    this.reason = reason;
  }
}

/** Joins the group whose season is open and returns its id. Safe to call twice. */
export async function joinOpenSeason(season = JOIN_SEASON): Promise<string> {
  // INVITE-1: the friend's code she arrived with, if any; the database records it only at a first join.
  const friend = readFriendCode();
  const { data, error, status } = await supabase().rpc('join_open_season', friend ? { p_season: season, p_friend: friend } : { p_season: season });
  if (error) {
    const known = FAILURES.find((r) => error.message.includes(r));
    throw new JoinDirectError(known ?? (isNetworkFailure(status, error.message) ? 'network' : 'unknown'));
  }
  if (friend) clearFriendCode();
  clearJoinIntent();
  clearPlaceEmail();
  return data as string;
}

/** What to say when joining didn't work, in plain words. */
export const JOIN_DIRECT_WHY: Record<JoinDirectFailure, string> = {
  season_unavailable: 'Sign-ups aren’t open right now.',
  place_needed: 'First, save your place on the Join page with this email. It takes a minute, and your family needs your WhatsApp number.',
  // SIGNUP-NEXT: one Gmail mailbox, spelled with other dots, already joined with another account.
  other_account: 'This Gmail address has already joined WMT, spelled another way. Sign out, then sign in with the email you joined with.',
  removed: 'You can’t rejoin this group. Ask the WMT team if you think this is wrong.',
  deactivated: 'Your membership is on hold. Ask an admin to bring you back.',
  deletion_requested: 'This account is being deleted, so it can’t join.',
  space_closed: 'This group isn’t open right now.',
  network: 'You seem to be offline. Check your connection and try again.',
  unknown: 'Something went wrong. Try again in a moment.',
};
