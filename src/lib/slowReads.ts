import type { Query, QueryClient } from '@tanstack/react-query';

/** M-01: how long a screen may wait for something it has nothing of yet before it says so. */
export const SLOW_AFTER_MS = 8_000;

/** The error of a read that is still on its way. */
export class SlowRead extends Error {
  constructor() {
    super('No answer yet');
    this.name = 'SlowRead';
  }
}

const waiting = (query: Query) => query.state.status === 'pending' && query.state.fetchStatus === 'fetching' && query.getObserversCount() > 0;

/**
 * M-01 (UX audit): on a weak connection a request can hang with neither an answer nor an error, and its screen showed
 * its loading shape for ever. After 8 seconds the read counts as failed, so the screen shows its <LoadError>. The
 * request is left running: if its answer still comes, it replaces the error by itself.
 */
export function watchSlowReads(client: QueryClient, after = SLOW_AFTER_MS): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const forget = (hash: string) => {
    clearTimeout(timers.get(hash));
    timers.delete(hash);
  };
  const stop = client.getQueryCache().subscribe(({ query, type }) => {
    if (type === 'removed' || !waiting(query)) return forget(query.queryHash);
    if (timers.has(query.queryHash)) return;
    timers.set(query.queryHash, setTimeout(() => {
      forget(query.queryHash);
      if (waiting(query)) query.setState({ status: 'error', error: new SlowRead(), errorUpdatedAt: Date.now() });
    }, after));
  });
  return () => {
    stop();
    [...timers.keys()].forEach(forget);
  };
}

/**
 * "Try again" has to let go of the requests that hang (asking again would only join the wait for them) and ask for all
 * of them afresh: a screen can be waiting for more than the one read its error names.
 */
export async function retrySlowReads(client: QueryClient): Promise<void> {
  const slow = client.getQueryCache().findAll({ predicate: (query) => query.state.error instanceof SlowRead });
  await Promise.all(slow.map((query) => query.cancel({ revert: true })));
  void client.refetchQueries({ type: 'active', predicate: (query) => slow.includes(query) });
}
