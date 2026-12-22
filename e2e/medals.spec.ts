import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run())
    .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}
/** The page's animation clock, a fixed step a frame: a runner draws 3D in software, and how slowly mustn't change the test. */
const frames = (page: Page, ms: number) => page.addInitScript((step) => {
  const real = window.requestAnimationFrame.bind(window);
  let now = 0;
  window.requestAnimationFrame = (run) => real(() => { now += step; run(now); });
}, ms);
/** Still for a moment: two pictures in a row are the same. */
async function atRest(page: Page) {
  await expect(async () => {
    const before = await page.getByTestId('medal-3d').screenshot();
    await page.waitForTimeout(300);
    expect(before.equals(await page.getByTestId('medal-3d').screenshot())).toBe(true);
  }).toPass({ timeout: 30_000 });
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`G-18: medal screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await frames(page, 16);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/medals');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    // MEDAL-ART: Muheez's pictures for the 5 earned belts, streaks and season and the 4 still ahead (in grey); the
    // course, juz and service have no picture yet, so they keep their stills.
    await expect(page.getByTestId('medal-art')).toHaveCount(9);
    await expect(page.locator('[data-testid="medal-art"][data-locked]')).toHaveCount(4);
    await expect(page.getByTestId('medal-still')).toHaveCount(3, { timeout: 30_000 });
    await expect.poll(() => page.locator('[data-testid="medal-art"] img').evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
      { timeout: 30_000 }).toBe(true);
    await checkScreen(page, testInfo, seen, `medals-case-${look}`, 'Medals');
    await noAxeFailures(page, 'case');
    await page.getByRole('link', { name: /Green belt/ }).click();
    // MEDAL-ART: a medal with a picture shows it large on its own page.
    await expect(page.getByRole('img', { name: 'Green belt medal' })).toBeVisible();
    await expect(page.getByTestId('medal-3d')).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `medals-one-${look}`, 'Green belt');
    await noAxeFailures(page, 'one');
    await page.goto('/dev/medals?none');
    await expect(page.getByText('360 XP to go', { exact: true })).toBeVisible();
    await expect(page.getByText('12 of 30 days in a row', { exact: true })).toBeVisible(); // N-87: streaks say how far along
    await checkScreen(page, testInfo, seen, `medals-none-${look}`, 'Medals');
    await noAxeFailures(page, 'none');
  });
}

// MEDAL-ART: medals with a picture show it still; one without (the course) still turns.
test('G-18: a medal turns with a drag, the button and the arrow keys, and comes to rest on a side', async ({ page }) => {
  test.slow();
  await frames(page, 16);
  await page.goto('/dev/medals/sample-6');
  const medal = page.getByTestId('medal-3d');
  await expect(medal).toBeVisible();
  await atRest(page);
  await expect(medal).toHaveAttribute('data-showing', 'front');
  const front = await medal.screenshot();
  // A picture of a medal, not an empty square.
  expect(front.length).toBeGreaterThan(20_000);
  const box = (await medal.boundingBox())!;
  const middle = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.1, middle);
  await page.mouse.down();
  // A little under half a turn, then held still, so it isn't thrown: it goes on to the nearer side, the back.
  await page.mouse.move(box.x + box.width * 0.8, middle, { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await expect(medal).toHaveAttribute('data-showing', 'back');
  await atRest(page);
  expect(front.equals(await medal.screenshot())).toBe(false);
  await expect(page.getByRole('img', { name: 'Sample course medal, back. Engraved: Sample course, Halimah' })).toBeVisible();
  await page.getByRole('button', { name: 'Turn it over' }).click();
  await expect(medal).toHaveAttribute('data-showing', 'front');
  await page.getByRole('img', { name: /Sample course medal/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(medal).toHaveAttribute('data-showing', 'back');
});

test('G-18: on a phone that can’t keep up, the turning medal gives way to a still', async ({ page }) => {
  await frames(page, 200);
  await page.goto('/dev/medals/sample-6');
  await expect(page.getByTestId('medal-still')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('medal-3d')).toHaveCount(0);
});

test('G-18: with Reduce motion it’s a still, and the button still shows the back', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dev/medals/sample-6');
  await expect(page.getByTestId('medal-still')).toBeVisible();
  await expect(page.getByTestId('medal-3d')).toHaveCount(0);
  const front = await page.getByTestId('medal-still').getAttribute('src');
  await page.getByRole('button', { name: 'Turn it over' }).click();
  await expect(page.getByRole('img', { name: /back\. Engraved/ })).toBeVisible();
  await expect.poll(() => page.getByTestId('medal-still').getAttribute('src')).not.toBe(front);
});

test('G-18: without 3D graphics there’s a flat drawing, and nothing breaks', async ({ page }) => {
  const seen = watch(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (real as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  await page.goto('/dev/medals/sample-6');
  await expect(page.getByTestId('medal-3d')).toHaveCount(0);
  await expect(page.getByRole('img', { name: /Sample course medal/ }).locator('svg')).toBeVisible();
  await page.getByRole('button', { name: 'Turn it over' }).click();
  await page.goto('/dev/medals');
  await expect(page.getByRole('link', { name: /Sample course/ }).locator('svg')).toBeVisible();
  expect(seen.pageErrors).toEqual([]);
});

test('G-18: switched off, the medal case isn’t offered (SHOW-REWARDS: one row for medals and certificates)', async ({ page }) => {
  test.skip(process.env.VITE_MEDALS === 'true', 'this build has them on');
  await page.goto('/dev/you');
  await expect(page.getByText('Medals and certificates', { exact: true })).toBeVisible();
  await expect(page.getByText('Medals', { exact: true })).toHaveCount(0);
  await page.goto('/dev/you/certificates');
  await expect(page.getByRole('heading', { name: 'Still to earn' })).toBeVisible();
  await expect(page.getByRole('link', { name: /See every medal/ })).toHaveCount(0);
});
