import * as Sentry from '@sentry/cloudflare';
import { sentryOptions, type SentryEnv } from '../../shared/sentry';
import worker from './index';

type Ctx = { waitUntil(promise: Promise<unknown>): void };
type Fetch = (request: Request, env: never, ctx: Ctx) => Response | Promise<Response>;
type Handler = Parameters<typeof Sentry.withSentry>[1];

// F-08: the notify Worker as deployed (wrangler.toml main), with errors reported to Sentry when SENTRY_DSN
// is set. index.ts is unchanged; this only wraps its handlers (workers/shared/sentry.ts says what is sent).
// Staging only (SENTRY_TEST_ROUTE): GET /v1/debug/sentry throws one labelled error, to check reports arrive.
const base = worker as unknown as { fetch: Fetch; scheduled?: unknown; queue?: unknown };
const handlers = {
  ...base,
  fetch(request: Request, env: SentryEnv & { SENTRY_TEST_ROUTE?: string }, ctx: Ctx) {
    if (env.SENTRY_TEST_ROUTE === 'true' && new URL(request.url).pathname === '/v1/debug/sentry') {
      throw new Error(`WMT notify Worker test error ${new Date().toISOString()}`);
    }
    return base.fetch(request, env as never, ctx);
  },
};

export default Sentry.withSentry((env: SentryEnv) => sentryOptions(env), handlers as unknown as Handler) as unknown as typeof handlers;
