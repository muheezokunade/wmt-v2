import type { Claim, Ledger } from './ledger';
import type { Fetch } from './providers';

/** What the handler needs from outside, so the tests can stand in for each. */
export interface Deps {
  fetch: Fetch;
  now(): number;
  /** The ledger, or null when this Worker has none bound. */
  ledger: Ledger | null;
  /** Work to finish after the answer has gone (ctx.waitUntil). */
  later(work: Promise<unknown>): void;
  /** The daily alert (Sentry, which emails Muheez). `day` groups it, so it's one issue a day. */
  alert(message: string, day: string): void;
}

/** The request's claim, or null when the ledger can't be reached (then Resend only, with its own key). */
export async function claimOrNull(deps: Deps, id: string, nowMs: number): Promise<{ store: Ledger; claim: Claim } | null> {
  if (!deps.ledger) return null;
  try {
    return { store: deps.ledger, claim: await deps.ledger.claim(id, nowMs) };
  } catch {
    return null;
  }
}
