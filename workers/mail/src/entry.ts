import * as Sentry from '@sentry/cloudflare';
import { sentryOptions, type SentryEnv } from '../../shared/sentry';
import { handleSendEmail, type Env } from './index';
import { ledgerFrom, MailLedger } from './ledger';

type Ctx = { waitUntil(promise: Promise<unknown>): void };
type Handler = Parameters<typeof Sentry.withSentry>[1];

/** MAIL-FALLBACK: the Worker as deployed. Sentry gets only the daily alert and real crashes: never a body or header. */
const worker = {
  fetch(request: Request, env: Env & SentryEnv, ctx: Ctx) {
    return handleSendEmail(request, env, {
      fetch: (input, init) => fetch(input, init),
      now: () => Date.now(),
      ledger: env.LEDGER ? ledgerFrom(env.LEDGER) : null,
      later: (work) => ctx.waitUntil(work),
      alert: (message, day) => {
        Sentry.withScope((scope) => {
          scope.setFingerprint(['mail-fallback', day]);
          Sentry.captureMessage(message, 'warning');
        });
      },
    });
  },
};

export { MailLedger };
export default Sentry.withSentry((env: SentryEnv) => sentryOptions(env), worker as unknown as Handler) as unknown as typeof worker;
