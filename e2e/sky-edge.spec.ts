import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { hasMember, signIn } from './support';

// P-01 (UX audit, 22 Dec): the sky ended in a colour the page doesn't have there, which drew a straight line across Dusk.
const sharp = createRequire(import.meta.url)('sharp') as typeof import('sharp');

for (const look of ['dawn', 'dusk'] as const) {
  test(`P-01: the sky melts into the page with no line, in ${look}`, async ({ page }) => {
    test.skip(!hasMember(), 'needs the test member');
    await signIn(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    for (const path of ['/today', '/goals', '/you', '/grow/quran']) {
      await page.goto(path);
      test.skip((await page.locator('html').getAttribute('data-look')) !== look, 'this build has Looks off (VITE_LOOKS)');
      await expect(page.locator('[data-sky-end]').first()).toBeAttached();
      await page.waitForTimeout(500); // the sky is measured once the first section has drawn
      // Only the sky and the page: everything on top is hidden. Beside a second column the sky is in its panel (data-sky-panel).
      const { edge, middle } = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('[data-wmt-app-main]')!;
        const inPanel = getComputedStyle(main, '::before').content === 'none';
        const holder = inPanel ? main.querySelector<HTMLElement>('[data-sky-panel]')! : main;
        main.querySelectorAll<HTMLElement>('*').forEach((el) => { el.style.visibility = 'hidden'; });
        if (inPanel) holder.style.visibility = 'visible';
        const sky = getComputedStyle(holder, '::before');
        const cut = parseFloat(/inset\(0px 0px ([\d.]+)px/.exec(sky.clipPath)?.[1] ?? '0');
        const box = holder.getBoundingClientRect();
        return { edge: Math.round(box.top + parseFloat(sky.height) - cut), middle: Math.round(box.left + box.width / 2) };
      });
      const { data, info } = await sharp(await page.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const colour = (y: number) => [0, 1, 2].map((k) => data[(y * info.width + middle) * 3 + k]!);
      const [above, below] = [colour(edge - 2), colour(edge + 2)];
      expect(Math.max(...above.map((value, k) => Math.abs(value - below[k]!))), `${path}: ${above} then ${below}`).toBeLessThanOrEqual(2);
    }
  });
}
