/** G-01: photo Rants in Plain, Dawn and Dusk at 390, 820 and 1440. Uses the made-up /dev/community/photos preview.
 *  Start the app with VITE_LOOKS=true on 5173, then: node scripts/looks/photo-rants.mjs */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium, expect } from '@playwright/test';

const origin = process.env.LOOKS_CANDIDATE_URL ?? 'http://127.0.0.1:5173';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Local previews only.');
const output = path.resolve(process.env.LOOKS_OUTPUT ?? 'test-results/photo-rants');
await mkdir(output, { recursive: true });
const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const browser = await chromium.launch({ executablePath: process.env.LOOKS_CHROMIUM || undefined, args: ['--no-sandbox'] });
let bad = 0;
for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
  for (const look of ['plain', 'dawn', 'dusk']) {
    const touch = width < 1440;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    await context.addInitScript((value) => localStorage.setItem('wmt.look', value), look);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const check = async (name) => {
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      await page.screenshot({ path: path.join(output, `${width}-${look}-${name}.png`) });
      const mine = violations.filter((v) => !['region', 'landmark-one-main', 'page-has-heading-one'].includes(v.id));
      if (mine.length || scroll || errors.length) bad++;
      console.log(`${width} ${look} ${name}: axe ${mine.map((v) => v.id + ' x' + v.nodes.length + ' ' + v.nodes[0].target).join(', ') || 0}; sideways scroll ${scroll}; page errors ${errors.length}`);
    };
    try {
      await page.goto(origin + '/dev/community/photos');
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const first = page.getByRole('article').first();
      const photos = first.getByRole('group', { name: /^2 photos/ });
      await expect(photos.getByRole('img', { name: 'Photo 1 of 2' })).toBeVisible();
      await check('two');
      if (touch) {
        // A real finger drag, through the browser's own touch input.
        const box = await photos.boundingBox();
        const cdp = await context.newCDPSession(page);
        const finger = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: box.x + box.width * at, y: box.y + 200 }] });
        await finger('touchStart', 0.8);
        for (let at = 0.77; at > 0.2; at -= 0.03) {
          await finger('touchMove', at);
          await page.waitForTimeout(16);
        }
        await finger('touchEnd');
      } else {
        await first.getByRole('button', { name: 'Next photo' }).click();
      }
      await expect(first.getByText('2/2', { exact: true })).toBeVisible();
      await expect(photos.getByRole('img', { name: 'Photo 2 of 2' })).toBeVisible();
      await expect.poll(() => photos.evaluate((node) => Math.abs(node.scrollLeft - node.clientWidth) < 1)).toBe(true); // snapped into place
      await expect(first.locator('[data-current]')).toHaveCSS('background-color', 'rgb(255, 116, 44)');
      await first.getByRole('button', { name: /more of Aisha/ }).click();
      await first.getByText('1 hour ago').scrollIntoViewIfNeeded();
      await check('swiped-open');
      const four = page.getByRole('group', { name: /^4 photos/ });
      await four.scrollIntoViewIfNeeded();
      for (let n = 1; n < 4; n++) await four.press('ArrowRight');
      await expect(page.getByRole('article').last().getByText('4/4', { exact: true })).toBeVisible();
      await expect(four.getByRole('img', { name: 'Photo 4 of 4' })).toBeVisible();
      await check('four-keys');
      for (const state of ['loading', 'error', 'moderation']) {
        await page.goto(`${origin}/dev/community/photos?state=${state}`);
        if (state === 'loading') await expect(page.getByRole('article').first()).toBeVisible();
        else await expect(page.getByText('couldn’t be opened').first()).toBeVisible();
        await check(state);
      }
    } catch (error) {
      bad++;
      console.log(`${width} ${look} FAILED: ${error.message.split('\n').slice(0, 4).join(' ')}`);
    }
    await context.close();
  }
}
await browser.close();
console.log(bad ? `${bad} problems` : 'All clean');
process.exitCode = bad ? 1 : 0;
