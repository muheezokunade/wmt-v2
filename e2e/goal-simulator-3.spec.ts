import { expect, test, type Page } from './helpers/test';

/**
 * GOAL-SIM 3 on the real pages, with made-up goals (/dev/goals/…?future). It needs a build with all three switches on, so it's
 * skipped everywhere else: VITE_GOAL_SIMULATOR, _2 and _3, and GOAL_SIMULATOR_3=true for this file.
 */
test.skip(process.env.GOAL_SIMULATOR_3 !== 'true', 'The goal simulator is switched off.');

const month = () => `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit' }).format(new Date())}-01`;
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (page: Page, name: string, fullPage = false) => {
  if (!process.env.PICTURES) return;
  await page.addStyleTag({ content: 'a[href="#root"] { display: none }' });
  await page.screenshot({ path: `${process.env.PICTURES}/${name}.png`, fullPage });
};

for (const look of ['dawn', 'dusk']) {
  test.describe(look, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((l) => localStorage.setItem('wmt.look', l), look);
    });

    test('the month review ends with where each goal is heading, and nothing above it moves when it comes', async ({ page }) => {
      await page.goto(`/dev/goals/review/${month()}?future`);
      const part = page.getByRole('region', { name: 'Where you’re heading' });
      await expect(part).toBeVisible();
      await expect(part.getByRole('listitem')).toHaveCount(5);
      await expect(part).toContainText('You changed the amount from 8 pages to 10.');
      await expect(part).not.toContainText('Read the Qur’an daily');
      const share = await page.getByRole('button', { name: 'Share my month' }).boundingBox();
      expect((await part.boundingBox())!.y).toBeGreaterThan(share!.y + share!.height);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await shot(page, `${look}-review`, true);
    });

    test('Your Future Self: they choose what goes on the card, and see it before they share it', async ({ page }) => {
      await page.goto('/dev/goals/future?future&cards');
      const open = page.getByRole('button', { name: 'Share where I’m heading' });
      await open.scrollIntoViewIfNeeded();
      expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await shot(page, `${look}-future`, true);
      await open.click();
      const ticks = page.getByRole('checkbox');
      await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2);
      for (const box of await page.locator('label').filter({ has: ticks }).all()) expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await shot(page, `${look}-pick`);
      await page.getByRole('button', { name: 'Make my card' }).click();
      await expect(page.getByRole('dialog').getByRole('img').first()).toBeVisible();
      await page.waitForTimeout(500);
      await shot(page, `${look}-card`);
    });

    test('the simulator looks as it did: history shows nothing there', async ({ page }) => {
      await page.goto('/dev/goals/simulate?goal=f3&future');
      await expect(page.getByText('80% is WMT’s mark.')).toBeVisible();
      await expect(page.getByText('Where you’re heading')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Share where I’m heading' })).toHaveCount(0);
    });
  });
}
