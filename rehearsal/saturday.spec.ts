import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { codeFromEmail } from './mail';

// SATURDAY (Reviewer, #830 25 Dec, 03:12): Saturday morning as if it's happening. A new member goes the whole way with
// sign-ups open: /join/2027, the form, the emailed code (from the local mail catcher), Welcome 1 to 6, the manifesto and
// her first Today. Once straight through, and once closing the app halfway and coming back. Made-up addresses on
// example.test, a local Supabase in the runner, nothing against staging or production.

const steps: string[] = [];
function note(info: TestInfo, line: string) {
  steps.push(`${info.project.name}: ${line}`);
  console.log(`# ${info.project.name}: ${line}`);
}

async function fits(page: Page, info: TestInfo, where: string) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide, `${where} scrolls sideways by ${wide}px`).toBeLessThanOrEqual(0);
  await info.attach(where, { body: await page.screenshot(), contentType: 'image/png' });
}

async function joinAndSignIn(page: Page, info: TestInfo, email: string) {
  await page.goto('/join/2027');
  await expect(page.getByRole('heading', { level: 1, name: 'Save your place' })).toBeVisible({ timeout: 30_000 });
  await fits(page, info, 'join step 1');
  await page.getByLabel('First name').fill('Amina');
  await page.getByLabel('WhatsApp number').fill('0810 000 0000');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to work on?' })).toBeVisible();
  await page.locator('fieldset input[type=checkbox]').first().check();
  await fits(page, info, 'join step 2');
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your place is saved' })).toBeVisible({ timeout: 30_000 });
  await fits(page, info, 'place saved');
  note(info, 'the form saved her place');

  await page.getByRole('link', { name: 'Open the app' }).click();
  await expect(page).toHaveURL(/\/signin/, { timeout: 30_000 });
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await fits(page, info, 'sign in');
  const asked = Date.now();
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page).toHaveURL(/\/signin\/code/, { timeout: 30_000 });
  const code = await codeFromEmail(email, asked);
  note(info, `the code came by email in ${((Date.now() - asked) / 1000).toFixed(1)} s`);
  await fits(page, info, 'code');
  await page.getByLabel('8-digit code', { exact: true }).fill(code);
  await expect(page).toHaveURL(/\/welcome\/1$/, { timeout: 60_000 });
  note(info, 'signed in, at Welcome 1');
}

/** Where she is stuck, if she is: the screen's heading, alerts and buttons, in the log. If the page didn't move, she taps
 * the same button once more (`again`), as people do, and the log says whether that worked. */
let lastTap: (() => Promise<void>) | null = null;
async function tap(page: Page, name: string | RegExp) {
  const button = page.getByRole('button', { name, exact: typeof name === 'string' });
  lastTap = () => button.click({ timeout: 10_000 });
  // At a person's pace: she looks at the screen for a moment before tapping.
  await page.waitForTimeout(Number(process.env.TAP_PAUSE_MS ?? 1_200));
  await button.click();
}
async function stuck(page: Page, info: TestInfo, want: RegExp) {
  try {
    await expect(page).toHaveURL(want, { timeout: 15_000 });
    return;
  } catch {
    if (lastTap) {
      note(info, `the page didn't move 15 s after her tap (wanting ${want}); she taps again`);
      await lastTap().catch(() => note(info, 'the second tap could not be made'));
    }
  }
  try {
    await expect(page).toHaveURL(want, { timeout: 20_000 });
    note(info, `the second tap worked (${want})`);
  } catch (error) {
    const seen = await page.evaluate(() => ({
      url: location.pathname,
      h1: document.querySelector('h1')?.textContent?.trim(),
      alerts: [...document.querySelectorAll('[role=alert],[role=status]')].map((e) => e.textContent?.trim()).filter(Boolean),
      buttons: [...document.querySelectorAll('button')].map((b) => `${b.textContent?.trim()}${b.disabled ? ' (off)' : ''}${b.getAttribute('aria-pressed') === 'true' ? ' (on)' : ''}`).slice(0, 20),
    }));
    note(info, `STUCK wanting ${want}: ${JSON.stringify(seen)}`);
    throw error;
  }
}

async function welcome(page: Page, info: TestInfo, n: number) {
  await stuck(page, info, new RegExp(`/welcome/${n}$`));
  await expect(page.locator('h1').first()).toBeVisible();
  if (n === 1) {
    const name = page.locator('#onb-name');
    if (!(await name.inputValue())) await name.fill('Amina');
    const pills = page.getByRole('radiogroup', { name: 'Brother or sister' });
    if (await pills.isVisible()) await pills.getByRole('radio', { name: 'Sister' }).click();
    const adult = page.getByRole('checkbox', { name: /18 or over/ });
    if (await adult.isVisible()) await adult.check();
    await fits(page, info, 'welcome 1');
    await tap(page, 'Continue');
    // Saturday's many Aminas: a name someone in WMT already has is refused, with a free one offered.
    const free = page.getByRole('button', { name: /^Use “/ });
    for (let offer = 0; offer < 3; offer += 1) {
      await page.waitForTimeout(3_000);
      if (!(await free.isVisible().catch(() => false))) break;
      note(info, `Welcome 1: “Amina” is taken; she reads “${(await page.locator('#onb-name-taken').innerText()).trim()}” and taps ${(await free.innerText()).trim()}`);
      await fits(page, info, 'welcome 1, name taken');
      // Tapping it saves and moves on by itself.
      await free.click();
    }
  } else if (n === 2) {
    await page.getByRole('button', { name: 'Fitness', exact: true }).click();
    await fits(page, info, 'welcome 2');
    await tap(page, 'That’s me');
  } else if (n === 3) {
    await page.getByRole('button', { name: 'Work swallows the day' }).click();
    await fits(page, info, 'welcome 3');
    await tap(page, 'Continue');
  } else if (n === 4) {
    const done = page.getByRole('button', { name: 'Looks good' });
    if (await done.isDisabled()) await page.locator('[aria-pressed]').first().click();
    await fits(page, info, 'welcome 4');
    await tap(page, 'Looks good');
  } else if (n === 5) {
    await page.getByRole('checkbox', { name: /accept the WMT rules/ }).check();
    await fits(page, info, 'welcome 5');
    await tap(page, /I commit/);
  } else if (n === 6) {
    const agree = page.getByRole('button', { name: 'I agree, my family can see my day' });
    if (await agree.isVisible().catch(() => false)) {
      await fits(page, info, 'welcome 6, family');
      await agree.click();
    }
    await expect(page.getByRole('button', { name: 'Continue to the manifesto' })).toBeVisible({ timeout: 30_000 });
    await fits(page, info, 'welcome 6');
    await tap(page, 'Continue to the manifesto');
  }
  note(info, `Welcome ${n} done`);
}

async function manifestoAndToday(page: Page, info: TestInfo, wantFamily?: boolean) {
  await stuck(page, info, /\/welcome\/manifesto$/);
  await expect(page.getByRole('heading', { level: 1, name: 'The WMT Manifesto' })).toBeVisible();
  const read = page.getByRole('button', { name: "I've read it, Bismillah" });
  await page.getByText('We choose progress over perfection.').scrollIntoViewIfNeeded();
  await read.scrollIntoViewIfNeeded();
  await fits(page, info, 'manifesto');
  await tap(page, "I've read it, Bismillah");
  await stuck(page, info, /\/(today|community\/family)$/);
  // Where she lands is where she stays (WebKit jumped to /you/manifesto 40 ms after Today).
  const landed = new URL(page.url()).pathname;
  await page.waitForTimeout(2_500);
  expect(new URL(page.url()).pathname, 'she stays where she landed').toBe(landed);
  note(info, `landed on ${landed} and stayed`);
  if (wantFamily !== undefined) expect(landed).toBe(wantFamily ? '/community/family' : '/today');
  if (!/\/today$/.test(page.url())) await page.goto('/today');
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  await expect(page.locator('main h1, main h2').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await fits(page, info, 'first Today');
  // Shown once: Today again after a reload, not Welcome.
  await page.reload();
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  note(info, 'first Today, and Today again after a reload');
}

const address = (info: TestInfo, kind: string) =>
  `qa-sat-${kind}-${info.project.name}-${randomBytes(4).toString('hex')}@example.test`;

// What went wrong under the page, in the log: failed requests (path and status only) and console errors.
test.beforeEach(async ({ context }, info) => {
  context.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    const write = r.request().method() !== 'GET' && /\/(rest|auth)\/v1\//.test(path);
    if (r.status() >= 400 || write) note(info, `HTTP ${r.status()} ${r.request().method()} ${path}`);
  });
  context.on('page', (p) => p.on('console', (m) => { if (m.type() === 'error') note(info, `console: ${m.text().slice(0, 300)}`); }));
  context.on('page', (p) => p.on('framenavigated', (f) => { if (f === p.mainFrame()) note(info, `at ${new URL(f.url()).pathname}`); }));
  context.on('requestfailed', (r) => note(info, `failed ${r.method()} ${new URL(r.url()).pathname}: ${r.failure()?.errorText}`));
});

test('Saturday: a new member by email, straight through', async ({ page }, info) => {
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) note(info, `at ${new URL(f.url()).pathname}`); });
  page.on('console', (m) => { if (m.type() === 'error') note(info, `console: ${m.text().slice(0, 300)}`); });
  const email = address(info, 'email');
  await joinAndSignIn(page, info, email);
  for (const n of [1, 2, 3, 4, 5, 6]) await welcome(page, info, n);
  await manifestoAndToday(page, info);
});

test('Saturday: a new member closes the app halfway and comes back', async ({ page, context }, info) => {
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) note(info, `at ${new URL(f.url()).pathname}`); });
  page.on('console', (m) => { if (m.type() === 'error') note(info, `console: ${m.text().slice(0, 300)}`); });
  const email = address(info, 'back');
  await joinAndSignIn(page, info, email);
  for (const n of [1, 2, 3]) await welcome(page, info, n);
  await expect(page).toHaveURL(/\/welcome\/4$/, { timeout: 30_000 });
  // She closes the app (the tab) at Welcome 4 and opens it again later, from the home screen.
  await page.close();
  note(info, 'closed the app at Welcome 4');
  const again = await context.newPage();
  await again.goto('/today');
  await expect(again).toHaveURL(/\/welcome\/4$/, { timeout: 60_000 });
  note(info, 'came back: still signed in, at Welcome 4');
  for (const n of [4, 5, 6]) await welcome(again, info, n);
  await manifestoAndToday(again, info);
});

/** A family of two for her, made in the local database (DB_URL), as an admin would before her first day. */
function giveFamily(email: string) {
  const db = process.env.DB_URL;
  if (!db || !/@(127\.0\.0\.1|localhost):/.test(db)) throw new Error('Local database only');
  const sql = `
    with me as (select id from auth.users where email = '${email}'),
         sp as (select id from public.spaces where slug = 'wmt'),
         f as (insert into public.buddy_families (space_id, name) select sp.id, 'Rehearsal family ' || substr(md5(random()::text), 1, 6) from sp returning id, space_id)
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
    select f.space_id, f.id, me.id, current_date from f, me;`;
  execFileSync('psql', [db, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql]);
}

test('Saturday: a new member with a family goes to the family page, and stays', async ({ page }, info) => {
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) note(info, `at ${new URL(f.url()).pathname}`); });
  const email = address(info, 'family');
  await joinAndSignIn(page, info, email);
  for (const n of [1, 2, 3, 4, 5]) await welcome(page, info, n);
  giveFamily(email);
  note(info, 'an admin put her in a family');
  await page.reload();
  await welcome(page, info, 6);
  await manifestoAndToday(page, info, true);
});
