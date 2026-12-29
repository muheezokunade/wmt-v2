import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

async function inLook(page: Page, look: string, path: string) {
  await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
  await page.goto(path);
  const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
  if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
  else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
}

// EVENTS (#27, Reviewer 20 Dec), no sign-in and nothing saved: the event page (/dev/events), registering, an ended
// event, and Admin › Events (/dev/admin-events), in each look at 390, 820 and 1440.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`EVENTS: the event page and registering in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await inLook(page, look, '/dev/events');
    await expect(page.getByRole('heading', { level: 1, name: 'Goal-Setting Night' })).toBeVisible();
    await expect(page.locator('a[href*="chat.whatsapp.com"], a[href*="meet."]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `events-${look}`, 'Goal-Setting Night');
    await noAxeFailures(page, 'event page');

    // EVENTS-DESIGN: the form is on the first screen; a later scene's Register free brings you back to it.
    const form = page.getByRole('form', { name: 'Register for Goal-Setting Night' });
    await expect(form.getByLabel('First name')).toBeVisible();
    await expect(page.getByText('48 people are going')).toBeVisible();
    await page.getByRole('button', { name: 'Register free' }).last().click();
    await expect(page.getByLabel('First name')).toBeFocused();
    await form.getByRole('button', { name: 'Register free' }).click();
    await expect(page.getByText('Add your first name.')).toBeVisible();
    await page.getByLabel('First name').fill('Aisha');
    await page.getByLabel('WhatsApp number').fill('08100000000');
    await page.getByLabel('Email').fill('aisha@example.test');
    await form.getByRole('button', { name: 'Register free' }).click();
    const done = page.getByRole('status');
    await expect(done.getByRole('heading', { name: 'You’re in, Aisha. See you on the 30th.' })).toBeVisible();
    await expect(done.getByRole('link', { name: 'Join the WhatsApp group' })).toHaveAttribute('href', /^https:\/\/chat\.whatsapp\.com\//);
    // The calendar file needs the registration Worker's address; without it (the preview), Google Calendar.
    await expect(done.getByRole('link', { name: 'Add to calendar' })).toHaveAttribute('href', /\/v1\/events\/calendar\?|^https:\/\/calendar\.google\.com\//);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `events-done-${look}`);
    await noAxeFailures(page, 'event registered');
  });

  test(`EVENTS: an ended event and Admin › Events in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await inLook(page, look, '/dev/events?ended');
    await expect(page.getByText('This event has ended.').first()).toBeVisible();
    await expect(page.getByLabel('First name')).toHaveCount(0);
    await noAxeFailures(page, 'event ended');

    await page.goto('/dev/admin-events');
    await expect(page.getByRole('list', { name: 'Events' }).getByRole('listitem')).toHaveCount(2);
    await checkScreen(page, testInfo, seen, `admin-events-${look}`, 'Events');
    await noAxeFailures(page, 'admin events');
    await page.getByRole('button', { name: 'New event' }).click();
    await expect(page.getByLabel('Title', { exact: true })).toBeVisible();
    await noAxeFailures(page, 'new event');
  });
}

test('EVENTS: /goal-setting-night goes to the Goal-Setting Night event page', async ({ page }) => {
  await page.goto('/goal-setting-night');
  await expect(page).toHaveURL(/\/events\/goal-setting-night-2027$/);
});

test('EVENTS: the site nav shows Join WMT next to Sign in, and sign-in offers "New to WMT?"', async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByRole('link', { name: 'Join WMT', exact: true }).first()).toHaveAttribute('href', '/join/2027');
  await page.goto('/signin');
  await expect(page.getByText('New to WMT?')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Join WMT 2027' })).toHaveAttribute('href', '/join/2027');
});

// FIX-JOIN-WMT (Muheez, 20 Dec, phone screenshot): in Dusk --ink is white, which made the white "Join WMT" button
// white on white. Every white button on the website keeps dark text whatever the look: --ink is forced to white here.
test('EVENTS: white buttons on the website keep dark text in Dusk', async ({ page }) => {
  await page.goto('/dev/events');
  await expect(page.getByRole('link', { name: 'Join WMT', exact: true })).toBeVisible();
  await page.evaluate(() => document.documentElement.style.setProperty('--ink', '#ffffff'));
  const colours = await page.evaluate(() => [...document.querySelectorAll('a, button')]
    .filter((el) => getComputedStyle(el).backgroundColor === 'rgb(255, 255, 255)' && el.getClientRects().length > 0)
    .map((el) => ({ text: (el as HTMLElement).innerText.trim(), colour: getComputedStyle(el).color })));
  expect(colours.map((c) => c.text)).toContain('Join WMT');
  for (const c of colours) expect(c.colour, c.text).not.toBe('rgb(255, 255, 255)');
});

// MENU-SOLID (Muheez, 29 Dec): in Dusk (every evening) the phone menu was see-through on an event's page, with the page's words
// behind its own and a white button with white words. It is the same solid white sheet in every look.
for (const look of ['plain', 'dawn', 'dusk']) {
  test(`MENU-SOLID: the phone menu is solid, and its button can be read, in ${look}`, async ({ page }) => {
    test.skip(page.viewportSize()!.width >= 720, 'the menu button is only on phones');
    await page.addInitScript((value) => localStorage.setItem('wmt.look', value), look);
    await page.goto('/dev/events');
    await page.evaluate((value) => { document.documentElement.dataset.look = value; }, look);
    await page.getByRole('button', { name: 'Menu' }).click();
    const sheet = page.getByRole('dialog', { name: 'Menu' });
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(sheet.getByRole('link', { name: 'How it works' })).toHaveCSS('color', 'rgb(23, 26, 32)');
    const join = sheet.getByRole('link', { name: /^Join WMT 2027$|^Open/ });
    await expect(join).toHaveCSS('background-color', 'rgb(23, 26, 32)');
    await expect(join).toHaveCSS('color', 'rgb(255, 255, 255)');
  });
}
