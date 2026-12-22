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

test('B-03: a long overspent figure stays on one line with its minus', async ({ page }) => {
  for (const [spent, shown] of [['200000000', '−₦1,500,000'], ['1300000000', '−₦12,500,000']] as const) {
    await page.goto('/dev/money?spent=' + spent);
    await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-10-01');
    const figure = page.getByText(shown, { exact: true });
    await expect(figure).toBeVisible();
    const spentLine = page.getByText('₦' + (Number(spent) / 100).toLocaleString('en-GB'), { exact: true });
    expect(await spentLine.evaluate((el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getClientRects().length; })).toBe(1);
    for (const text of ['100%', '200%']) {
      await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, text);
      const box = await figure.evaluate((el) => ({ lines: el.getClientRects().length, tall: el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).fontSize),
        left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right }));
      expect(box.lines, `${shown} at ${text}`).toBe(1);
      expect(box.tall).toBeLessThan(2);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  }
});

test('B-04: a long name ends inside its own column', async ({ page }, testInfo) => {
  const widths = testInfo.project.name === '1440' ? [1024, 1280, 1366, 1440, 1920] : [page.viewportSize()!.width];
  await page.goto('/dev/you/members');
  const row = page.getByRole('button', { name: /Halimah/ });
  await row.locator('[title="Halimah"]').evaluate((el) => { el.textContent = 'Abdulrahmanabdulrahmanabdulrahm'; });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    // The console's own width beside its menu; the preview's column is a phone's.
    if (width >= 1024) await page.locator('[data-wmt-app-main]').evaluate((main, w) => { (main as HTMLElement).style.maxWidth = Math.min(1152, w - 288) + 'px'; }, width);
    const over = await page.getByText('Abdulrahmanabdulrahmanabdulrahm').evaluate((el) => {
      const cell = el.closest('button > span')!;
      const next = [...el.closest('button')!.children].find((child) => child !== cell && child.getClientRects().length)!;
      return { past: el.getBoundingClientRect().right - next.getBoundingClientRect().left, clipped: getComputedStyle(el).overflowX };
    });
    // On a phone it wraps, as it always has; a single word this long is the laptop's case.
    if (width < 1024) { expect(over.clipped).toBe('visible'); continue; }
    expect(over.past, `at ${width}`).toBeLessThanOrEqual(0);
    expect(over.clipped).toBe('hidden');
  }
});
