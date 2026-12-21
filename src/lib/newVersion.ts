/**
 * A screen whose code didn't load: a new version went out while the app was open, and the old
 * version's files are gone (the host answers a missing file with the app page, which a browser
 * won't run as code). Chrome, Firefox and Safari word it differently.
 */
export function isChunkError(error: unknown): boolean {
  return error instanceof Error && isChunkErrorMessage(error.message);
}

/** The same check on a message alone, for an error report that carries only its text. */
export function isChunkErrorMessage(message: string | undefined): boolean {
  return typeof message === 'string' && /dynamically imported module|Importing a module script failed|module script|Unable to preload CSS|Failed to load module script|is not a valid JavaScript MIME type/i.test(message);
}

/**
 * 21 Dec (members after a deploy, "it's complaining about a CSS issue"): a screen opened from an older
 * version asks for its styles, which the new deploy removed, and Vite throws "Unable to preload CSS for …".
 * Vite announces that as 'vite:preloadError' first: take the new version (reload once) instead of crashing.
 */
export function watchPreloadErrors(target: Window = window, reload: () => boolean = () => reloadOnceForNewVersion()): void {
  target.addEventListener('vite:preloadError', (event) => {
    if (reload()) event.preventDefault();
  });
}

const RELOADED = 'wmt.reloadedForNewVersion';

/** Reload once to get the new version's files; not again within a minute (no reload loop). */
export function reloadOnceForNewVersion(storage: Storage = sessionStorage, reload: () => void = () => window.location.reload()): boolean {
  // Offline, a missing file means no connection, not a new version: a reload would only show the
  // browser's own offline page (SESS-01, flight mode). Leave the screen as it is.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const last = Number(storage.getItem(RELOADED) ?? 0);
  if (Date.now() - last < 60_000) return false;
  storage.setItem(RELOADED, String(Date.now()));
  reload();
  return true;
}

const RETRIES = 'wmt.bootRetries';

/**
 * 21 Dec (a member, after a deploy): the one reload above can land while the host is still putting the
 * new version out, so the files fail again and the member was left on "Something went wrong". At boot,
 * keep trying a few more times, a few seconds apart, before giving up. Returns the wait in ms before the
 * next reload, or null when it has tried enough (4 times in 2 minutes).
 */
export function nextBootRetry(storage: Storage = sessionStorage, now = Date.now()): number | null {
  let tries: number[] = [];
  try {
    tries = (JSON.parse(storage.getItem(RETRIES) ?? '[]') as number[]).filter((t) => now - t < 120_000);
  } catch {
    tries = [];
  }
  if (tries.length >= 4) return null;
  storage.setItem(RETRIES, JSON.stringify([...tries, now]));
  return [3_000, 5_000, 8_000, 12_000][tries.length] ?? 12_000;
}
