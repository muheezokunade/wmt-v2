import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// GOAL-LOOK (#27, Reviewer 20 Dec): Add and Edit goal in the look's colours, sample data and no sign-in, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`GOAL-LOOK: Add and Edit goal in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/new');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('radiogroup', { name: 'Pillar' }).getByRole('radio')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Save goal' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `goal-new-${look}`, 'New goal');
    await noAxeFailures(page, 'new goal');

    await page.goto('/dev/goals/g1/edit');
    await expect(page.getByText('Commitment window')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeInViewport();
    await checkScreen(page, testInfo, seen, `goal-edit-${look}`, 'Edit goal');
    await noAxeFailures(page, 'edit goal');
    await page.getByRole('button', { name: 'Goal options' }).click();
    await expect(page.getByRole('dialog', { name: 'Goal options' }).getByRole('button', { name: 'Delete goal' })).toBeVisible();
  });
}

// Reviewer's four fixes on #615 (20 Dec), measured in the browser at 360 and 390 wide.
for (const width of [360, 390]) {
  test.describe(`GOAL-LOOK fixes at ${width}`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('GOAL-LOOK-R1: the target number is 44px, weight 300, -0.04em', async ({ page }) => {
      await page.goto('/dev/goals/g1/edit');
      const number = page.getByRole('textbox', { name: 'Target number' });
      await expect(number).toBeVisible();
      const style = await number.evaluate((el) => {
        const c = getComputedStyle(el);
        return { size: c.fontSize, weight: c.fontWeight, spacing: parseFloat(c.letterSpacing) };
      });
      expect(style.size).toBe('44px');
      expect(style.weight).toBe('300');
      expect(style.spacing).toBeCloseTo(-1.76, 1);
    });

    test('GOAL-LOOK-R2: all four pillar labels show in full', async ({ page }) => {
      await page.goto('/dev/goals/new');
      const radios = page.getByRole('radiogroup', { name: 'Pillar' }).getByRole('radio');
      await expect(radios).toHaveCount(4);
      const cut = await radios.evaluateAll((els) => els.flatMap((el) => {
        const label = el.querySelector('span')!;
        const box = el.getBoundingClientRect();
        const text = label.getBoundingClientRect();
        const clipped = label.scrollWidth > label.clientWidth + 1 || text.left < box.left - 1 || text.right > box.right + 1;
        return clipped ? [label.textContent] : [];
      }));
      expect(cut).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    // The fields size to what they show: at 360 the goal's placeholder itself wraps to two lines, so the
    // one-line check uses a short goal. Before the fix both fields were 96px tall whatever they held.
    test('GOAL-LOOK-R3: the goal is one line tall for a short goal, and Why about two', async ({ page }) => {
      await page.goto('/dev/goals/new');
      const goal = page.getByRole('textbox', { name: 'Your goal' });
      const why = page.getByRole('textbox', { name: 'Why it matters' });
      await expect(goal).toBeVisible();
      expect((await why.boundingBox())!.height).toBeLessThan(72);
      await goal.fill('Read Quran daily');
      expect((await goal.boundingBox())!.height).toBeLessThan(56);
      await goal.fill('Pray all five prayers on time every day this month, with the sunnah prayers too');
      expect((await goal.boundingBox())!.height).toBeGreaterThan(56);
    });

    test('GOAL-LOOK-R4: "Add an action" has its icon and a gap, and nothing hides behind Save', async ({ page }) => {
      await page.goto('/dev/goals/g1/edit');
      const add = page.getByRole('button', { name: 'Add an action' });
      const gap = await add.evaluate((el) => {
        const icon = el.querySelector('svg');
        const text = el.querySelector('span');
        if (!icon || !text) return -1;
        return text.getBoundingClientRect().left - icon.getBoundingClientRect().right;
      });
      expect(gap).toBeGreaterThanOrEqual(6);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.mouse.move(width / 2, 400);
      await page.mouse.wheel(0, 5000);
      const saveTop = (await page.getByRole('button', { name: 'Save changes' }).boundingBox())!.y - 12;
      const card = (await page.getByText('Commitment window').locator('xpath=ancestor::div[1]').boundingBox())!;
      expect(card.y + card.height).toBeLessThanOrEqual(saveTop);
    });
  });
}

// The Looks check (th01-states, 20 Dec) found the chosen pillar looked like the rest in high contrast.
test('GOAL-LOOK-R5: in high contrast the chosen pillar looks different from the rest', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/dev/goals/new');
  const radios = page.getByRole('radiogroup', { name: 'Pillar' }).getByRole('radio');
  await expect(radios).toHaveCount(4);
  await radios.first().click();
  await expect(radios.first()).toHaveAttribute('aria-checked', 'true');
  const look = (el: Element) => { const c = getComputedStyle(el); return [c.color, c.backgroundColor, c.borderColor, c.borderWidth, c.borderStyle, c.outlineStyle, c.fontWeight].join(','); };
  const chosen = await radios.first().evaluate(look);
  const other = await radios.nth(1).evaluate(look);
  expect(chosen).not.toBe(other);
});
