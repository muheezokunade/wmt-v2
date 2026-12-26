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
  return typeof message === 'string' && (/dynamically imported module|Importing a module script failed|module script|Unable to preload CSS|Failed to load module script|is not a valid JavaScript MIME type/i.test(message) || isBrokenCopyMessage(message));
}

/**
 * SAFARI-IMPORT (Sentry WMT-V2-APP-D, 25 Dec): a file of the app came, but empty or cut short, so another file can't find
 * what it imports from it. WebKit says "Importing binding name 't' is not found.", Chrome "The requested module './x.js'
 * does not provide an export named 't'", Firefox "import not found: t". The service worker answers from its stored copy
 * first, so a plain reload brings back the same broken file (shown in Chromium, 26 Dec): Try again has to drop the stored
 * copies first (lib/reload.ts, openAfresh's `fresh`). These are still reported, unlike a file that didn't come, because
 * why a copy breaks isn't known yet.
 */
export function isBrokenCopyMessage(message: string | undefined): boolean {
  return typeof message === 'string' && /Importing binding name .+ is not found|does not provide an export named|import not found:/i.test(message);
}
export function isBrokenCopy(error: unknown): boolean {
  return error instanceof Error && isBrokenCopyMessage(error.message);
}

/** main.tsx, before the first screen: the app itself didn't load. index.html takes it from there. */
export const BOOT_FAILED_EVENT = 'wmt:boot-failed';
