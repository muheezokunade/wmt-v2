import { existsSync, readFileSync } from 'node:fs';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** The staging test member's session, written by e2e/setup-member.mjs (never committed). */
export const SESSION_FILE = 'e2e/.auth/session.json';
export const hasMember = () => existsSync(SESSION_FILE);
/** A synthetic staging fixture's session (e2e/setup-fixture-session.mjs), e.g. fixtureSession('story'). */
export const fixtureSession = (kind: string) => `e2e/.auth/fixture-${kind}.json`;
export const hasFixture = (kind: string) => existsSync(fixtureSession(kind));

/** Signs the page in as the staging test member (or a fixture's session file) before the app loads ("remember this phone"). */
export async function signIn(page: Page, sessionFile: string = SESSION_FILE): Promise<void> {
  const session = readFileSync(sessionFile, 'utf8');
  const until = String(Date.now() + 24 * 60 * 60 * 1000);
  await page.addInitScript(
    ([value, rememberUntil]) => {
      window.localStorage.setItem('wmt.remember_until', rememberUntil);
      window.localStorage.setItem('wmt-auth', value);
    },
    [session, until] as const,
  );
}

/**
 * The tick sheet's answer, tapped as a person would. On the old Today an action can sit just where the sheet's button comes
 * up, and lib/secondTap.ts ignores a second tap on the same spot within 400 ms.
 */
export async function answerSheet(page: Page, name: string): Promise<void> {
  const button = page.getByRole('dialog').getByRole('button', { name });
  await expect(button).toBeVisible();
  await page.waitForTimeout(450);
  await button.click();
}

/** TODAY-DONE: ticked actions fold into one row, "7 done". */
const doneRow = (page: Page) => page.getByRole('button', { name: /^\d+ done\b/ });

/** Opens that row, so a ticked action can be found. */
export async function showDone(page: Page): Promise<void> {
  await expect(doneRow(page)).toBeVisible();
  const opened = (await doneRow(page).getAttribute('aria-expanded')) !== 'true';
  if (opened) await doneRow(page).click();
  await expect(doneRow(page)).toHaveAttribute('aria-expanded', 'true');
  // #830 (26 Dec, G-15 after midnight): a tap on a done action within 400 ms of opening the row is a second tap to
  // src/lib/secondTap.ts, and is dropped, as answerSheet already allows for. A person is slower; the test waits too.
  if (opened) await page.waitForTimeout(450);
}

/** Waits for Today, brings `action` into view if it's already ticked, and says whether it can be ticked now (not after 11pm Lagos). */
export async function canTick(page: Page, action: Locator): Promise<boolean> {
  const closed = page.getByRole('region', { name: 'How today closed' });
  await expect(action.or(doneRow(page)).or(closed).first()).toBeVisible();
  if (await closed.isVisible()) return false;
  if (!(await action.isVisible())) await showDone(page);
  return (await action.getAttribute('aria-disabled')) !== 'true' && !(await action.isDisabled());
}

/**
 * Uncaught page errors fail the test; console errors are attached for the reviewer. Anything the
 * Content-Security-Policy refuses (AUD-07) fails the test too: checkScreen checks `cspBlocked`.
 */
export function watch(page: Page): { pageErrors: string[]; consoleErrors: string[]; cspBlocked: string[] } {
  const seen = { pageErrors: [] as string[], consoleErrors: [] as string[], cspBlocked: [] as string[] };
  page.on('pageerror', (err) => seen.pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') seen.consoleErrors.push(msg.text());
    if (/Content Security Policy/i.test(msg.text())) seen.cspBlocked.push(msg.text());
  });
  return seen;
}

/**
 * The checks every screen gets: its heading shows, nothing scrolls sideways, no uncaught error.
 * Then a full-page screenshot for the reviewer, named after the screen.
 */
export async function checkScreen(
  page: Page,
  testInfo: TestInfo,
  seen: ReturnType<typeof watch>,
  name: string,
  heading?: string | RegExp,
): Promise<void> {
  const h1 = page.locator('h1').first();
  await expect(h1).toBeVisible();
  if (heading) await expect(h1).toHaveText(heading);
  await page.waitForLoadState('networkidle').catch(() => undefined);

  const overflow = await page.evaluate(() => {
    const doc = document.scrollingElement ?? document.documentElement;
    return doc.scrollWidth - window.innerWidth;
  });
  expect(overflow, `${name} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);

  // Full page, with the fixed bottom nav put at the end so it doesn't cover the middle of long pages.
  await page.screenshot({
    path: `test-results/screens/${testInfo.project.name}/${name}.png`,
    fullPage: true,
    style: ':has(> nav[aria-label="Main"]){position:static !important}',
  });
  if (seen.consoleErrors.length) {
    await testInfo.attach('console-errors', { body: seen.consoleErrors.join('\n'), contentType: 'text/plain' });
  }
  expect(seen.pageErrors, `uncaught errors on ${name}`).toEqual([]);
  expect(seen.cspBlocked, `refused by the Content-Security-Policy on ${name} (AUD-07)`).toEqual([]);
}
