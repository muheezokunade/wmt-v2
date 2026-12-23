import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// YOU-LOOK (approved by Muheez, 22 Dec), with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk:
// a member with a week behind them, a new member's first evening, and larger text.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`YOU-LOOK: You in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you?week&member&paid');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('region', { name: 'Last 7 days' })).toContainText('4 of 5 days on track');
    await expect(page.getByRole('link', { name: /^Your buddy/ })).toContainText('on track today');
    await expect(page.getByRole('link', { name: /^Membership/ })).toContainText('Paid to');
    await expect(page.getByText('ADMIN')).toHaveCount(0);
    for (const target of await page.locator('main a, main button, [data-wmt-app-main] a, [data-wmt-app-main] button').all()) {
      const box = await target.boundingBox();
      if (box) expect(Math.round(box.height), (await target.textContent()) ?? '').toBeGreaterThanOrEqual(44);
    }
    await checkScreen(page, testInfo, seen, `you-member-${look}`, 'You');
    await noViolations(page);

    await page.goto('/dev/you?new&member&nobuddy&trial&zero');
    await expect(page.getByText('Your first day is tomorrow')).toBeVisible();
    await expect(page.getByText('An admin will pair you within 24 hours.')).toBeVisible();
    await expect(page.getByRole('link', { name: /^Your buddy/ })).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `you-new-${look}`, 'You');
    await noViolations(page);

    // An admin has one row more, leading with what waits; every admin page is behind it.
    await page.goto('/dev/you?week&admin&paid');
    const tools = page.getByRole('region', { name: 'Admin' }).getByRole('link');
    await expect(tools).toHaveCount(1);
    await expect(tools).toHaveAttribute('href', '/admin');
    await expect(tools).toContainText('5 without a buddy7 7 waiting');
    await checkScreen(page, testInfo, seen, `you-admin-${look}`, 'You');
    await noViolations(page);

    // TABLET and LAPTOP: who she is sits beside what she opens; a phone keeps one column.
    await page.goto('/dev/you?week&member&paid');
    const beside = async () => {
      const [who, open] = await Promise.all([page.getByRole('region', { name: 'Belt journey' }).boundingBox(), page.getByRole('region', { name: 'Your buddy' }).boundingBox()]);
      return open!.x >= who!.x + who!.width && open!.y < who!.y;
    };
    await expect(page.getByRole('region', { name: 'Your buddy' })).toBeVisible();
    expect(await beside()).toBe(testInfo.project.name !== '390');
    if (testInfo.project.name === '1440') {
      // The laptop board: 408 and 600 wide, 32 apart, with the sky in the first one's panel only.
      const [who, open] = [(await page.getByRole('region', { name: 'Profile' }).boundingBox())!, (await page.getByRole('region', { name: 'Your buddy' }).boundingBox())!];
      expect([who.width, open.width, open.x - who.x - who.width, open.y - who.y].map(Math.round)).toEqual([408, 600, 32, 0]);
      // A small laptop, or a tablet on its side: the tablet's two equal columns, in the space beside the menu.
      for (const width of [1024, 1180, 1280, 1311]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await beside(), `at ${width}`).toBe(true);
        const [a, b] = [(await page.getByRole('region', { name: 'Profile' }).boundingBox())!, (await page.getByRole('region', { name: 'Your buddy' }).boundingBox())!];
        expect(Math.abs(a.width - b.width), `equal at ${width}`).toBeLessThanOrEqual(1);
        expect(Math.round(b.x + b.width - a.x), `no wider than beside the menu at ${width}`).toBeLessThanOrEqual(width - 240 - 32);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `at ${width}`).toBe(true);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    if (testInfo.project.name === '820') {
      for (const [width, two] of [[767, false], [768, true], [1023, true], [1024, true]] as const) {
        await page.setViewportSize({ width, height: 1000 });
        expect(await beside(), `at ${width}`).toBe(two);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `at ${width}`).toBe(true);
      }
      await page.setViewportSize({ width: 820, height: 1180 });
    }

    // At twice the text size nothing runs off the side, and there is only room for one column. (On a laptop the width
    // rule reads the browser's own text setting, which a page can't change: there, a narrower window stands in for it.)
    if (testInfo.project.name === '1440') await page.setViewportSize({ width: 1180, height: 900 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await beside()).toBe(false);
    expect(seen.pageErrors).toEqual([]);
  });
}
