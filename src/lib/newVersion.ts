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

/** main.tsx, before the first screen: the app itself didn't load. index.html takes it from there. */
export const BOOT_FAILED_EVENT = 'wmt:boot-failed';
