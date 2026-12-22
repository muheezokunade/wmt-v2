import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

// UX Auditor, 22 Dec: B-03 (an overspent month looked like money left) and B-04 (Admin › Members printed its columns on
// top of each other on a laptop). Made-up money and members, no sign-in.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function check(page: Page, project: string, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name}: no sideways scrolling`).toBeLessThanOrEqual(0);
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${project}/${name}.png` });
}

/** Rows whose cells touch or cross the next one, by what they print, not by their boxes. */
const crossing = (page: Page) => page.getByRole('button', { pressed: false }).filter({ has: page.locator('span > span') }).evaluateAll((rows) => rows.flatMap((row) => {
  const cells = [...row.children].filter((cell) => cell.getClientRects().length).map((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    const box = cell.getBoundingClientRect();
    const clipped = getComputedStyle(cell).overflowX !== 'visible';
    return { left: box.left, right: clipped ? box.right : Math.max(box.right, range.getBoundingClientRect().right) };
  });
  return cells.slice(1).flatMap((cell, i) => (cell.left < cells[i]!.right ? [`${row.textContent}: ${cells[i]!.right} past ${cell.left}`] : []));
}));

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`B-03 and B-04 in ${look}`, async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    await page.goto('/dev/money');
    await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-10-01');
    await expect(page.getByText('−₦125,000')).toBeVisible();
    await expect(page.getByText('Overspent', { exact: true })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await check(page, project, `money-overspent-${look}`);

    await page.goto('/dev/you/members');
    await expect(page.getByText('Halimah').first()).toBeVisible();
    // The console gives this page up to 1,152 px beside its menu; the preview's column is a phone's.
    if (project === '1440') await page.locator('[data-wmt-app-main]').evaluate((main) => { (main as HTMLElement).style.maxWidth = '1152px'; });
    expect(await crossing(page), 'no column over another').toEqual([]);
    if (project === '1440') await expect(page.getByText('MEMBERSHIP', { exact: true })).toBeVisible();
    await check(page, project, `admin-members-${look}`);
    await page.getByRole('button', { name: /Halimah/ }).click();
    expect(await crossing(page), 'nor with a member open').toEqual([]);
    const card = page.getByRole('region', { name: 'Halimah' });
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth), 'the email stays inside the card').toBeLessThanOrEqual(0);
    await check(page, project, `admin-members-open-${look}`);
  });
}
