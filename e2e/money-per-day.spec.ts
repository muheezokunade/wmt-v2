import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

// MONEY-PER-DAY (UX Auditor's boards, 22 Dec): what's left a day, and a way to fix an overspent budget. Made-up money.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function check(page: Page, project: string, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name}: no sideways scrolling`).toBeLessThanOrEqual(0);
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${project}/${name}.png` });
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MONEY-PER-DAY in ${look}`, async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/money?now');
    await expect(page.getByText('₦18,450 a day')).toBeVisible();
    await expect(page.getByRole('link', { name: /budget$/ })).toHaveCount(0);
    await check(page, project, `money-per-day-${look}`);

    await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-10-01');
    const fix = page.getByRole('link', { name: 'Change October’s budget' });
    await expect(fix).toBeVisible();
    expect((await fix.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => window.scrollTo(0, 0));
    await check(page, project, `money-fix-budget-${look}`);
    await expect(fix).toHaveAttribute('href', /\/plan\?month=2026-10-01$/);
  });
}
