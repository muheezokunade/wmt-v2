import { useEffect, useState } from 'react';

/**
 * JOIN-SWITCH (Muheez, 22 Dec): sign-ups on /join/2027 open at launch, now the morning of 29 December (MAIN-ADDRESS). Whether they're open is a live
 * setting in the database (season_open; the owner changes it in Admin → Sign-ups), so opening them needs no build. The
 * database refuses a sign-up while they're closed, whatever this page thinks.
 * The home page loads without the app, so this asks with one small request, as publicEvents.ts does.
 */
const KEY = 'wmt.join';
/** The old app's sign-up, and how to join before launch. MAIN-ADDRESS: until 29 December, when that address becomes these pages. */
export const JOIN_NOW_URL = 'https://wemovetomorrow.com/2027';
// Reviewer, 24 Dec: the old app takes sign-ups until its address changes, at 07:00 Lagos on the 29th.
const OLD_SIGN_UP_ENDS = Date.parse('2026-12-29T06:00:00Z');
export const oldSignUpOpen = (now = Date.now()) => now < OLD_SIGN_UP_ENDS;
const EVENT_OVER = Date.parse('2026-12-30T23:00:00Z');
/** Whether the Goal-Setting Night is still to come (to the end of 30 December in Lagos). After it, no page names it. */
export const beforeLaunch = (now = Date.now()) => now < EVENT_OVER;
/** The day sign-ups open, in Lagos. MAIN-ADDRESS (Reviewer, 24 Dec): the morning of 29 December, with the address change. */
const OPENING_DAY = Date.parse('2026-12-28T23:00:00Z');
export const openingDayCame = (now = Date.now()) => now >= OPENING_DAY;
/** What a Join button says while sign-ups are closed. */
export const joinSoon = (now?: number) => (openingDayCame(now) ? 'Opening soon' : 'Opens 29 December');
/** The same inside a sentence: "Sign-ups open …". */
export const joinWhen = (now?: number) => (openingDayCame(now) ? 'very soon' : 'on 29 December');

const settings = () => ({ url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_ANON_KEY });
/** Previews only: ?closed shows every page as it is while sign-ups are closed. */
const showClosed = () => import.meta.env.VITE_WMT_BUILD !== 'production' && new URLSearchParams(window.location.search).has('closed');

export async function fetchJoinOpen(season = '2027'): Promise<boolean> {
  const { url, key } = settings();
  // A line that hangs counts as no answer, so the Join page never stays on "Loading…".
  const late = new AbortController();
  const timer = window.setTimeout(() => late.abort(), 10_000);
  const response = await fetch(`${url}/rest/v1/rpc/season_open`, {
    method: 'POST',
    signal: late.signal,
    headers: { apikey: key!, ...(key!.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_season: season }),
  }).finally(() => window.clearTimeout(timer));
  const data: unknown = response.ok ? await response.json() : null;
  if (typeof data !== 'boolean') throw new Error('season_unknown');
  return data;
}

/** One request for everything on the page that asks at the same moment. */
let asking: Promise<boolean> | null = null;
const shared = () => (asking ??= fetchJoinOpen().finally(() => { asking = null; }));

/** Before the answer comes: what it was last time on this device, or closed until launch. */
function guess(): boolean {
  try {
    const kept = window.localStorage.getItem(KEY);
    if (kept) return kept === 'open';
  } catch { /* nothing kept */ }
  return openingDayCame();
}

/**
 * Whether sign-ups are open. `known` is false until the answer is in (or can't be had, and the guess stands). `closed` is
 * true only once the database has said so: nothing says when they open before that (#27, 23 Dec: on a slow line on
 * launch night every page said "Opens 30 December" for a second, with sign-ups open). `watch`
 * asks again every 20 seconds while they're closed, and on coming back to the tab, so a page someone is waiting on opens.
 */
export function useJoinOpen(watch = false): { open: boolean; known: boolean; closed: boolean } {
  const [state, setState] = useState(() => {
    if (showClosed()) return { open: false, known: true, closed: true, fixed: true };
    // No database in this build (local, tests): open.
    if (!settings().url || !settings().key) return { open: true, known: true, closed: false, fixed: true };
    return { open: guess(), known: false, closed: false, fixed: false };
  });
  const { open, fixed } = state;
  useEffect(() => {
    if (fixed) return;
    let live = true;
    const ask = () => shared().then((now) => {
      if (!live) return;
      try { window.localStorage.setItem(KEY, now ? 'open' : 'closed'); } catch { /* private mode */ }
      setState({ open: now, known: true, closed: !now, fixed: false });
    }, () => { if (live) setState((was) => ({ ...was, known: true })); });
    void ask();
    if (!watch || open) return () => { live = false; };
    const again = () => { if (document.visibilityState === 'visible') void ask(); };
    const timer = window.setInterval(again, 20_000);
    document.addEventListener('visibilitychange', again);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, [fixed, watch, open]);
  return { open, known: state.known, closed: state.closed };
}
