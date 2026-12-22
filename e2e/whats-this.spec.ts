import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// WHATS-THIS (Dec-35): the short explainer on Year goals, Weekly review, Month review, Pause, Report a problem,
// Ask for more time, New group and Excused days. Sample data, at 390 in Plain, Dawn and Dusk.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev previews have no app shell, so the two landmark rules are the app layout's job; every other rule runs.
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run;
    return (await run(document, { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } }))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  });
  expect(violations, name).toEqual([]);
}

const SCREENS: Array<[string, string, (page: Page) => Promise<void>, string[]]> = [
  ['year goals', '/dev/goals/year?cards=new', (p) => p.getByRole('button', { name: /^Write my \d+ goals$/ }).click(), ['About Your \\d+ goals']],
  ['weekly review', '/dev/goals/week?weekly=open', async () => {}, ['About Keep it or set an aim', 'About What will you do differently next week\\?']],
  ['month review', '/dev/looks-states/recap/2026-11-01?review', async () => {}, ["About The month's questions"]],
  ['pause', '/dev/you/pause', async () => {}, ['About New request', 'About What to pause']],
  ['excused days', '/dev/today?sister', (p) => p.getByRole('button', { name: 'Start excused days' }).click(), ['About Back on']],
  ['report a problem', '/dev/you/settings', (p) => p.getByRole('button', { name: 'Report a problem' }).click(), ['About What happened\\?']],
  ['more time', '/dev/you/membership?renewal', (p) => p.getByRole('button', { name: 'Ask for more time' }).first().click(), ['About Why do you need more time\\?']],
  ['new group', '/dev/new-space', async (p) => {
    await expect(p.getByRole('button', { name: 'About Group name' })).toBeVisible();
    await p.getByRole('textbox', { name: 'Group name', exact: true }).fill('Sample circle');
    await p.getByRole('button', { name: 'Next' }).click();
  }, ['About A day counts when this much is done', 'About The day closes at', 'About After a missed day', 'About Leave days each month']],
];

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  for (const [name, path, open, buttons] of SCREENS) {
    test(`WHATS-THIS: ${name} in ${look}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== '390', 'phone width');
      const seen = watch(page);
      await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
      await page.goto(path);
      const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
      if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
      else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
      await open(page);
      for (const b of buttons) await expect(page.getByRole('button', { name: new RegExp(`^${b}$`) })).toBeVisible();
      // The first one opens its explanation in a sheet, and Got it closes it again.
      await page.getByRole('button', { name: new RegExp(`^${buttons[0]}$`) }).click();
      const sheet = page.getByRole('dialog').last();
      await expect(sheet.getByRole('button', { name: 'Got it' })).toBeVisible();
      await sheet.getByRole('button', { name: 'Got it' }).click();
      await checkScreen(page, testInfo, seen, `whats-this-${name.replace(/ /g, '-')}-${look}`);
      await noAxeFailures(page, name);
    });
  }
}
