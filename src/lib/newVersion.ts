import { reloadIfAllowed } from './reload';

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

/**
 * 21 Dec (members after a deploy, "it's complaining about a CSS issue"): a screen opened from an older
 * version asks for its styles, which the new deploy removed, and Vite throws "Unable to preload CSS for …".
 * Vite announces that as 'vite:preloadError' first: take the new version (one reload) instead of crashing.
 * Before the first screen is up it's left to fail, so that opening the app has one way to recover (index.html).
 */
export function watchPreloadErrors(target: Window = window, reload: () => boolean = () => reloadIfAllowed()): void {
  target.addEventListener('vite:preloadError', (event) => {
    // The "Skip to content" link comes before any screen and isn't one.
    if (!document.querySelector('#root > :not(a[href="#root"])')) return;
    if (reload()) event.preventDefault();
  });
}
