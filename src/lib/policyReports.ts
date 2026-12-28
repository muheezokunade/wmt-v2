import { reportError } from './monitoring';

/**
 * AUD-07: tells Sentry when the Content-Security-Policy stops something, so a missing address shows up as one
 * report instead of a member saying a button does nothing. Only the rule and the site's name are sent: never the
 * full address, which can carry a signed link. Each once per visit.
 */
type Violation = Pick<SecurityPolicyViolationEvent, 'effectiveDirective' | 'blockedURI' | 'sourceFile' | 'disposition'>;

/**
 * Scripts from sites WMT never uses, put into the page by another app's built-in browser (Reviewer, #830 26 Dec: one
 * from Facebook on the event page at 14:10Z, blocked as it should be). Left out for scripts only: the same site in any
 * other rule, or any site not named here, is still reported.
 */
export const NEVER_OURS_SCRIPTS: readonly string[] = ['https://connect.facebook.net'];

/** What was stopped, or null when it isn't ours to fix: code put in by a browser extension or an in-app browser. */
export function blockedSite({ effectiveDirective, blockedURI, sourceFile }: Violation): string | null {
  if (/^(?!https?:)[a-z-]*extension:/i.test(sourceFile ?? '')) return null;
  try {
    const url = new URL(blockedURI);
    if (/^script-src/.test(effectiveDirective ?? '') && NEVER_OURS_SCRIPTS.includes(url.origin)) return null;
    return /^(https?|wss?):$/.test(url.protocol) ? url.origin : null;
  } catch {
    // "inline", "eval", "data", "blob": the build checks our own inline script, so these aren't the app's.
    return null;
  }
}

export function watchPolicy(target: EventTarget = document, report: typeof reportError = reportError): void {
  const seen = new Set<string>();
  target.addEventListener('securitypolicyviolation', (event) => {
    const violation = event as SecurityPolicyViolationEvent;
    const site = blockedSite(violation);
    const key = `${violation.effectiveDirective} ${site}`;
    if (!site || seen.has(key)) return;
    seen.add(key);
    const error = new Error(`${violation.disposition === 'report' ? 'Would be blocked' : 'Blocked'} by the Content-Security-Policy: ${key}`);
    error.name = 'ContentSecurityPolicy';
    report(error, { page: window.location.pathname });
  });
}
