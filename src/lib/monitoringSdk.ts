// Keep the lazy chunk limited to the APIs used by our error reporter.
// Returning the entire SDK namespace from the loader retains unused integrations.
export { captureException, init, setUser } from '@sentry/react';
