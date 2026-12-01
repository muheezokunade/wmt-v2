/**
 * Where to go after signing in: the page the member was on, or the invite link they opened.
 * Kept in sessionStorage so it survives the trip to Google and back. Only same-site paths are
 * accepted, so a crafted link cannot send someone to another site after sign-in.
 *
 * peekNext() is safe to call while rendering; clearNext() runs once the member has arrived.
 */

const NEXT_KEY = 'wmt.next';

export function safePath(path: string | null | undefined): string | null {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return null;
  if (path.startsWith('/signin') || path.startsWith('/auth/')) return null;
  return path;
}

export function setNext(path: string): void {
  const safe = safePath(path);
  try {
    if (safe) window.sessionStorage.setItem(NEXT_KEY, safe);
  } catch {
    // Without storage the member lands on Today, which is fine.
  }
}

export function peekNext(fallback = '/today'): string {
  try {
    return safePath(window.sessionStorage.getItem(NEXT_KEY)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function clearNext(): void {
  try {
    window.sessionStorage.removeItem(NEXT_KEY);
  } catch {
    // Nothing to clear.
  }
}
