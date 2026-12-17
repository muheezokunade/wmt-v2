import * as Sentry from '@sentry/cloudflare';
import { sentryOptions, type SentryEnv } from '../../shared/sentry';
import worker, { WatchdogError } from './index';

type Handler = Parameters<typeof Sentry.withSentry>[1];

/** The shared settings (nothing personal is sent), plus the watchdog's own grouping: see WatchdogError. */
export function watchdogOptions(env: SentryEnv) {
  const options = sentryOptions(env);
  if (!options) return undefined;
  const clean = options.beforeSend;
  return {
    ...options,
    beforeSend(event, hint) {
      const error = hint.originalException;
      if (error instanceof WatchdogError) event.fingerprint = error.fingerprint;
      return clean ? clean(event, hint) : event;
    },
  } satisfies typeof options;
}

export default Sentry.withSentry((env: SentryEnv) => watchdogOptions(env), worker as unknown as Handler) as unknown as typeof worker;
