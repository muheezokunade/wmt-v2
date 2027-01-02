import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// GOAL-STEPS (Muheez, 2 Jan 2027): a goal in three steps, Goal, Actions, Plan; and the owner opening goal setting mid-month.
// Sample data, no sign-in, nothing saved.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const broken = async (page: Page) => {
  await page.evaluate(axe);
  return page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`));
};
// The app ignores a second tap made within a moment of a page change, so nobody double-taps into the next page.
const next = async (page: Page, name: string) => { await page.waitForTimeout(800); await page.getByRole('button', { name, exact: true }).click(); };
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
const only390 = () => test.skip(test.info().project.name !== '390', 'sets its own width');

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`GOAL-STEPS: a goal, an action, one that follows it, and the plan, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/steps?at=2027-01-04');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const shot = async (name: string, heading: string) => {
      await checkScreen(page, testInfo, seen, `goal-steps-${name}-${look}`, heading);
      expect(await broken(page), name).toEqual([]);
    };

    await shot('1-goal', 'Set your big goal');
    await page.getByLabel('My goal').fill('Learn to cook');
    await next(page, 'Next: break it into actions');
    await title(page, 'Break it into actions');
    await next(page, 'Next: see my plan');
    await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await next(page, 'Add your first action');
    await page.getByLabel('What will you do?').fill('Cook one meal');
    await page.getByRole('radio', { name: 'A few days' }).check({ force: true });
    await next(page, 'Add action');
    await title(page, 'Break it into actions');
    await next(page, 'Add the next action');
    await page.getByLabel('What will you do?').fill('Cook for the family');
    await expect(page.getByRole('radio', { name: /^After “Cook one meal”/ })).toBeChecked();
    await shot('2-action', 'Next action');
    await next(page, 'Add action');
    await shot('3-actions', 'Break it into actions');
    await next(page, 'Next: see my plan');
    // Each bar's days are in words too.
    await expect(page.getByText(/Tue\s5\sJan to Sat\s9\sJan/)).toBeVisible();
    await expect(page.getByText(/Sun\s10\sJan to/).first()).toBeVisible();
    await shot('4-plan', 'Here’s your plan');
  });
}

test('GOAL-STEPS: nothing goes off the side at 320px or at 200% text, and the button never covers the field', async ({ page }) => {
  only390();
  for (const [width, height, large] of [[320, 568, false], [390, 844, true], [320, 568, true]] as const) {
    await page.setViewportSize({ width, height });
    if (large) await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('font-size', '200%', 'important')));
    for (const path of ['/dev/goals/steps?example', '/dev/goals/steps/new', '/dev/goals/steps/g1/edit', '/dev/goals/steps/g1/edit?open', '/dev/you/goal-setting?open']) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}${large ? ', 200%' : ''}`).toBeLessThanOrEqual(1);
    }
    await page.goto('/dev/goals/steps');
    const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(3);
    const names = await steps.evaluateAll((all) => all.map((el) => { const words = document.createRange(); words.selectNode(el.firstChild!); const b = words.getBoundingClientRect(); return [b.left, b.right] as const; }));
    names.slice(1).forEach(([left], i) => expect(left - names[i]![1], `between step names ${i + 1} and ${i + 2} at ${width}${large ? ', 200%' : ''}`).toBeGreaterThanOrEqual(4));
    expect(names[2]![1], `the last step name at ${width}${large ? ', 200%' : ''}`).toBeLessThanOrEqual(width);
    const field = page.getByLabel('My goal');
    await field.click();
    await field.fill('Learn to cook');
    const clear = await field.evaluate((el) => { const b = el.getBoundingClientRect(); const on = document.elementFromPoint(b.x + b.width / 2, b.bottom - 4); return el === on || el.contains(on); });
    expect(clear, `the field at ${width}${large ? ', 200%' : ''}`).toBe(true);
  }
});

test('GOAL-WINDOW-OWNER: what members see while it’s open, and the owner’s page', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.clock.setFixedTime(new Date(2027, 0, 12, 10, 0));
  await page.goto('/dev/goals?open');
  await expect(page.getByText(/^Goal setting is open until Thu 14 Jan, 9:00pm\./)).toBeVisible();
  await page.goto('/dev/goals/steps/g1/edit?open');
  await expect(page.getByText(/Your changes start tomorrow, Wed 13 Jan\./)).toBeVisible();
  await page.goto('/dev/you/goal-setting?open');
  await expect(page.getByRole('group', { name: 'Everyone' }).getByRole('button', { name: 'Close now' })).toBeVisible();
  await checkScreen(page, testInfo, seen, 'goal-setting-open', 'Open goal setting');
  expect(await broken(page)).toEqual([]);
  // For everyone it asks once more, as it reaches every member.
  await page.goto('/dev/you/goal-setting');
  await next(page, 'Open');
  await expect(page.getByRole('dialog', { name: /^Open goal setting for everyone until Wed 13 Jan, 9:00pm\?$/ })).toBeVisible();
  await checkScreen(page, testInfo, seen, 'goal-setting-asked');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/dev/you/goal-setting?admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});
