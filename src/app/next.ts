/**
 * Where to go after signing in: the page the member was on, or the invite link they opened.
 * Kept in sessionStorage so it survives the trip to Google and back. Only same-site paths are
 * accepted, so a crafted link cannot send someone to another site after sign-in.
 *
 * peekNext() is safe to call while rendering; clearNext() runs once the member has arrived.
 */

const NEXT_KEY = 'wmt.next';
const CHECK_ORIGIN = 'https://wmt.invalid';
// Browsers drop tabs and newlines inside a URL and read a backslash as a slash, so "/\t/evil.example"
// and "/\\evil.example" become "//evil.example". Refuse control characters and backslashes anywhere.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f\\]/;

export function safePath(path: string | null | undefined): string | null {
  if (!path || !path.startsWith('/') || path.startsWith('//') || UNSAFE.test(path)) return null;
  if (path.startsWith('/signin') || path.startsWith('/auth/')) return null;
  try {
    // Whatever else a browser might do with it, it must resolve to this site.
    if (new URL(path, CHECK_ORIGIN).origin !== CHECK_ORIGIN) return null;
  } catch {
    return null;
  }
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

/** The code of the invite link she opened before signing in, if that's how she got here (M-68). */
export function nextInvite(): string | null {
  const code = /^\/invite\/([^/?#]+)/.exec(peekNext(''))?.[1];
  try {
    return code ? decodeURIComponent(code) : null;
  } catch {
    return null;
  }
}

export function clearNext(): void {
  try {
    window.sessionStorage.removeItem(NEXT_KEY);
  } catch {
    // Nothing to clear.
  }
}
