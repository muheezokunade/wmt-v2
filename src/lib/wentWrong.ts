export const NO_CONNECTION = 'No connection. Check your internet and try again.';

/** A request that never reached us, in each browser's words (Chrome, Safari, Firefox), or our own errors' word for it. */
const NEVER_LEFT = /failed to fetch|load failed|networkerror|fetch failed|network request failed|^network$/i;

/** When we have no better words for it: her line, or us. "On our side" is only said when we answered (#27, 23 Dec). */
export function wentWrong(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error ?? '');
  return navigator.onLine === false || NEVER_LEFT.test(message) ? NO_CONNECTION : 'Something went wrong on our side. Please try again.';
}
