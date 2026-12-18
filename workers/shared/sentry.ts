import type { CloudflareOptions } from '@sentry/cloudflare';

/**
 * F-08: Sentry for every Worker (project wmt-v2-workers, EU), tagged staging or production. Off when
 * SENTRY_DSN isn't set. No personal data: no headers (they carry the member's sign-in token), bodies,
 * cookies, query strings or user; URLs lose their query and fragment. The files Worker's settings,
 * shared so every Worker sends the same (and only the same) things.
 */
export type SentryEnv = { SENTRY_DSN?: string; SENTRY_ENVIRONMENT?: string };

const withoutQuery = (url: string | undefined) => url?.replace(/[?#].*$/, '');

export function sentryOptions(env: SentryEnv): CloudflareOptions | undefined {
  if (!env.SENTRY_DSN) return undefined;
  return {
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? 'development',
    tracesSampleRate: 0,
    // AUD2-11: every Worker error is sent. The job and watchdog alerts come through here, so they are never sampled or
    // filtered; only the app samples its own errors (src/lib/monitoring.ts), to leave Sentry's free quota for these.
    sampleRate: 1,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    beforeSend(event) {
      if (event.request) {
        event.request = { url: withoutQuery(event.request.url) };
      }
      delete event.user;
      return event;
    },
  };
}
