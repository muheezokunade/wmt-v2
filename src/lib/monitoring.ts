/**
 * Error reporting (F-08, 01 Engineering Design 3): Sentry, project wmt-v2-app, EU data region.
 * Only errors: no performance tracing, no session replay. No personal data: nothing is gathered
 * about the user automatically, no cookies, headers, bodies or query strings (sign-in codes and
 * tokens can appear in those); only the member's random account id is attached.
 *
 * Sentry (~30 KB compressed) loads right after the first screen, not with it, so the first
 * route stays small. Off when the build has no VITE_SENTRY_DSN (local development, tests).
 */

import { appRelease } from './release';
import { isBrokenCopy, isBrokenCopyMessage, isChunkError, isChunkErrorMessage } from './newVersion';

type SentryModule = typeof import('./monitoringSdk');

const dsn = import.meta.env.VITE_SENTRY_DSN;
export const isMonitoringOn = Boolean(dsn);

let loading: Promise<SentryModule> | null = null;
let pendingUser: string | null | undefined;

/**
 * Sentry WMT-V2-APP-4 (Reviewer, 15 Dec): "Failed to fetch dynamically imported module" after a
 * deploy. RouteError says so and a tap loads the new version, so the member recovers; the report
 * only filled Muheez's Sentry email. A report is a chunk error if the thrown error is one, or, when
 * Sentry has only the text (an unhandled rejection), if any of its exception messages is.
 */
export function isChunkErrorReport(
  event: { exception?: { values?: { value?: string }[] } },
  hint?: { originalException?: unknown },
): boolean {
  // SAFARI-IMPORT: a broken copy is still reported: its cause isn't known yet.
  const values = event.exception?.values ?? [];
  if (isBrokenCopy(hint?.originalException) || values.some((exception) => isBrokenCopyMessage(exception.value))) return false;
  if (isChunkError(hint?.originalException)) return true;
  return values.some((exception) => isChunkErrorMessage(exception.value));
}

type ReportEvent = { exception?: { values?: { type?: string; value?: string; stacktrace?: { frames?: { filename?: string }[] } }[] } };

/**
 * AUD2-11 (re-audit, #27, 18 Dec): the watchdog alerts through Sentry, and once noisy app errors use up Sentry's free
 * monthly quota, its alerts stop too. So the app samples its errors in production (all of them during the beta: see
 * PRODUCTION_SAMPLE_RATE), sends all of them on previews and staging, where we debug, drops known noise and sends the
 * same error from one device once per 10 minutes.
 * The Workers' job and watchdog alerts are never sampled: workers/shared/sentry.ts. Runbook: docs/runbooks/uptime.md.
 */
export function appSampleRate(build: string | undefined = import.meta.env.VITE_WMT_BUILD): number {
  return build === 'production' ? PRODUCTION_SAMPLE_RATE : 1;
}
// AUD3-SENTRY (re-audit 2, #27, 18 Dec 2026): every production error during the beta, while there are few members
// and each error matters. Go back to 0.25 after the first busy week of January 2027. The noise filter and the
// 10-minute repeat limit stay on throughout.
const PRODUCTION_SAMPLE_RATE = 1;

// Sentry adds the address to the browser's own words, "Load failed (wemovetomorrow.com)" (WMT-V2-APP-G, 28 Dec), so both forms count.
const NOISE = [
  /^Failed to fetch( \([^)]*\))?$/i, // Chrome, offline or the connection dropped
  /^Load failed( \([^)]*\))?$/i, // Safari
  /NetworkError when attempting to fetch resource/i, // Firefox
  /Internet connection appears to be offline/i,
  /network connection was lost/i,
  /user aborted a request|signal is aborted|operation was aborted|fetch is aborted/i, // a fetch the app or the browser cancelled
  /ResizeObserver loop/i, // harmless browser warning
];
const EXTENSION = /^(chrome|moz|safari|safari-web|ms-browser)-extension:\/\//i;

/** Known noise that tells us nothing we can fix: offline, aborted fetches, browser extensions, the ResizeObserver loop. */
export function isNoiseReport(event: ReportEvent, hint?: { originalException?: unknown }): boolean {
  const thrown = hint?.originalException;
  if (thrown instanceof Error || (typeof DOMException !== 'undefined' && thrown instanceof DOMException)) {
    if (thrown.name === 'AbortError') return true;
  }
  for (const exception of event.exception?.values ?? []) {
    if (exception.type === 'AbortError') return true;
    if (exception.value && NOISE.some((pattern) => pattern.test(exception.value!))) return true;
    // Thrown from an extension's own code: the frame where it was thrown (the last) is the extension's.
    const frames = (exception.stacktrace?.frames ?? []).filter((frame) => frame.filename);
    const top = frames[frames.length - 1]?.filename;
    if (top && EXTENSION.test(top)) return true;
  }
  return false;
}

const REPEAT_MS = 10 * 60_000;
const SEEN = 'wmt.sentrySeen';
const seenInPage = new Map<string, number>();
type SeenStorage = Pick<Storage, 'getItem' | 'setItem'>;

function reportKey(event: ReportEvent): string {
  const exception = event.exception?.values?.[event.exception.values.length - 1];
  const frames = (exception?.stacktrace?.frames ?? []).filter((frame) => frame.filename);
  const where = withoutQuery(frames[frames.length - 1]?.filename) ?? '';
  return `${exception?.type ?? ''}|${exception?.value ?? ''}|${where}`.slice(0, 300);
}

/** True when this device already sent the same error in the last 10 minutes; otherwise remembers it and says false. */
export function isRepeatReport(event: ReportEvent, now = Date.now(), storage: SeenStorage | undefined = safeLocalStorage()): boolean {
  const key = reportKey(event);
  let seen: Record<string, number> | null = null;
  try {
    seen = storage ? (JSON.parse(storage.getItem(SEEN) ?? '{}') as Record<string, number>) : null;
  } catch {
    seen = null;
  }
  if (!seen) {
    const last = seenInPage.get(key);
    if (last !== undefined && now - last <= REPEAT_MS) return true;
    seenInPage.set(key, now);
    return false;
  }
  const last = seen[key];
  if (typeof last === 'number' && now - last <= REPEAT_MS) return true;
  const kept: Record<string, number> = {};
  for (const [k, t] of Object.entries(seen)) if (typeof t === 'number' && now - t <= REPEAT_MS) kept[k] = t;
  kept[key] = now;
  try {
    storage!.setItem(SEEN, JSON.stringify(kept));
  } catch {
    seenInPage.set(key, now);
  }
  return false;
}

function safeLocalStorage(): SeenStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Drops the query string and hash from a URL (codes and tokens can be in them). */
export function withoutQuery(url: string | undefined): string | undefined {
  return url?.replace(/[?#].*$/, '');
}

const POST_PAGE = /\/community\/post\/[^/?#\s]+/g;
/**
 * ANON-COMMENTS: a report carries the member's account id, so it must not say which post they had open, or that they
 * commented and when. A post's address loses its id, and nothing done on a post's page is noted.
 */
export const withoutPost = (text: string | undefined) => text?.replace(POST_PAGE, '/community/post');
type Crumb = { category?: string; data?: Record<string, unknown> };
export function cleanCrumb<T extends Crumb>(crumb: T, page = window.location.pathname): T | null {
  const url = typeof crumb.data?.url === 'string' ? crumb.data.url : '';
  if (/\/rpc\/(reply_community_post|community_post)\b/.test(url)) return null;
  if (page.includes('/community/post/') && crumb.category !== 'navigation') return null;
  for (const key of ['url', 'to', 'from']) {
    const value = crumb.data?.[key];
    if (typeof value === 'string') crumb.data![key] = withoutPost(withoutQuery(value));
  }
  return crumb;
}

export function startMonitoring(): void {
  if (!dsn || loading) return;
  loading = import('./monitoringSdk').then((Sentry) => {
    Sentry.init({
      dsn,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT ?? 'development',
      release: appRelease(),   // ONE-RELEASE: from index.html, not the bundle
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
      sampleRate: appSampleRate(),
      beforeSend(event, hint) {
        if (isChunkErrorReport(event, hint)) return null;
        if (isNoiseReport(event, hint)) return null;
        if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
        if (event.request) {
          event.request.url = withoutPost(withoutQuery(event.request.url));
          delete event.request.cookies;
          delete event.request.data;
          delete event.request.headers;
          delete event.request.query_string;
        }
        event.transaction = withoutPost(event.transaction);
        if (typeof event.extra?.screen === 'string') event.extra.screen = withoutPost(event.extra.screen);
        // Last, so only a report that would really be sent counts as seen.
        if (isRepeatReport(event)) return null;
        return event;
      },
      beforeBreadcrumb(crumb) {
        return cleanCrumb(crumb);
      },
    });
    if (pendingUser !== undefined) Sentry.setUser(pendingUser ? { id: pendingUser } : null);
    return Sentry;
  });
}

/** Tag reports with the member's random account id (never their email). */
export function setMonitoringUser(userId: string | null): void {
  if (!dsn) return;
  pendingUser = userId;
  void loading?.then((Sentry) => Sentry.setUser(userId ? { id: userId } : null));
}

/** Sends a labelled test error and resolves with its event id (/dev/sentry). */
export async function sendTestError(): Promise<string | null> {
  if (!dsn || !loading) return null;
  const Sentry = await loading;
  return Sentry.captureException(new Error(`WMT test error ${new Date().toISOString()}`), { tags: { test: 'f-08' } });
}

export function reportError(error: unknown, context?: Record<string, unknown>): void {
  if (!dsn) return;
  void loading?.then((Sentry) => Sentry.captureException(error, context ? { extra: context } : undefined));
}
