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
  return typeof message === 'string' && /dynamically imported module|Importing a module script failed|module script/i.test(message);
}

const RELOADED = 'wmt.reloadedForNewVersion';

/** Reload once to get the new version's files; not again within a minute (no reload loop). */
export function reloadOnceForNewVersion(storage: Storage = sessionStorage, reload: () => void = () => window.location.reload()): boolean {
  const last = Number(storage.getItem(RELOADED) ?? 0);
  if (Date.now() - last < 60_000) return false;
  storage.setItem(RELOADED, String(Date.now()));
  reload();
  return true;
}
