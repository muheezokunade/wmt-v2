/**
 * Error reporting (F-08, 01 Engineering Design 3): Sentry, project wmt-v2-app, EU data region.
 * Only errors: no performance tracing, no session replay. No personal data: nothing is gathered
 * about the user automatically, no cookies, headers, bodies or query strings (sign-in codes and
 * tokens can appear in those); only the member's random account id is attached.
 *
 * Sentry (~30 KB compressed) loads right after the first screen, not with it, so the first
 * route stays small. Off when the build has no VITE_SENTRY_DSN (local development, tests).
 */

import { isChunkError, isChunkErrorMessage } from './newVersion';

type SentryModule = typeof import('./monitoringSdk');

const dsn = import.meta.env.VITE_SENTRY_DSN;
export const isMonitoringOn = Boolean(dsn);

let loading: Promise<SentryModule> | null = null;
let pendingUser: string | null | undefined;

/**
 * Sentry WMT-V2-APP-4 (Reviewer, 15 Dec): "Failed to fetch dynamically imported module" after a
 * deploy. RouteError already reloads once to get the new version, so the member recovers; the report
 * only filled Muheez's Sentry email. A report is a chunk error if the thrown error is one, or, when
 * Sentry has only the text (an unhandled rejection), if any of its exception messages is.
 */
export function isChunkErrorReport(
  event: { exception?: { values?: { value?: string }[] } },
  hint?: { originalException?: unknown },
): boolean {
  if (isChunkError(hint?.originalException)) return true;
  return (event.exception?.values ?? []).some((exception) => isChunkErrorMessage(exception.value));
}

/** Drops the query string and hash from a URL (codes and tokens can be in them). */
export function withoutQuery(url: string | undefined): string | undefined {
  return url?.replace(/[?#].*$/, '');
}

export function startMonitoring(): void {
  if (!dsn || loading) return;
  loading = import('./monitoringSdk').then((Sentry) => {
    Sentry.init({
      dsn,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT ?? 'development',
      release: import.meta.env.VITE_RELEASE,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
      beforeSend(event, hint) {
        if (isChunkErrorReport(event, hint)) return null;
        if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
        if (event.request) {
          event.request.url = withoutQuery(event.request.url);
          delete event.request.cookies;
          delete event.request.data;
          delete event.request.headers;
          delete event.request.query_string;
        }
        return event;
      },
      beforeBreadcrumb(crumb) {
        if (crumb.data && typeof crumb.data.url === 'string') crumb.data.url = withoutQuery(crumb.data.url);
        if (crumb.data && typeof crumb.data.to === 'string') crumb.data.to = withoutQuery(crumb.data.to);
        if (crumb.data && typeof crumb.data.from === 'string') crumb.data.from = withoutQuery(crumb.data.from);
        return crumb;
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
