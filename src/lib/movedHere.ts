/**
 * MOVED-HERE (Reviewer, #830 25 Dec, for Muheez's yes): someone sent on from an old address on wemovetomorrow.com is told on sign-in
 * that WMT has moved, to use the same email as before, and that there's no password now. The main address and app. keep nothing in
 * common, so the main address adds ?wmt_moved=1 to the address it sends them to (lib/mainGate.ts). Here it is read once, kept for this
 * tab only, and taken off the address before the router starts. It goes once she's signed in (lib/auth/session.ts).
 * Someone who opens app. by themselves, or a page on the main address and taps one of its links, never has it.
 */
export const MOVED_PARAM = 'wmt_moved';
const KEY = 'wmt.moved_here';

/** The address the main address sends someone to, marked, unless it's Join: Join says nothing about signing in. */
export function markMovedHere(to: string): string {
  const url = new URL(to);
  if (url.pathname.startsWith('/join/')) return to;
  url.searchParams.set(MOVED_PARAM, '1');
  return url.href;
}

/** Runs first in main.tsx, on app.: keeps the mark for this tab and takes it off the address. */
export function keepMovedHere(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(MOVED_PARAM)) return;
    url.searchParams.delete(MOVED_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    window.sessionStorage.setItem(KEY, '1');
  } catch {
    // Storage off: she sees sign-in as it is.
  }
}

export function movedHere(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Signed in: not kept any longer. */
export function forgetMovedHere(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}
