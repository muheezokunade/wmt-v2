import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// A dev preview page. The test reads each card's own blob: URL with fetch to check it's a PNG, which
// the Content-Security-Policy (AUD-07) rightly refuses: the app never fetches its own blob: or data:
// URLs. So this one spec runs without the policy; every other spec runs with it.
test.use({ bypassCSP: true });

test('all ten share examples render ivory 9:16 PNGs', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/share-cards');
  const cards = page.locator('figure img');
  await expect(cards).toHaveCount(10);
  for (const card of await cards.all()) {
    const properties = await card.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const pixel = document.createElement('canvas').getContext('2d')!;
      pixel.drawImage(image, 0, 0);
      return {
        type: (await fetch(image.src)).headers.get('content-type'),
        size: [image.naturalWidth, image.naturalHeight],
        background: [...pixel.getImageData(0, 0, 1, 1).data],
      };
    });
    expect(properties, await card.getAttribute('alt') ?? 'share card').toEqual({
      type: 'image/png', size: [1080, 1920], background: [248, 244, 234, 255],
    });
  }
  await checkScreen(page, testInfo, seen, 'ivory-cards');
});
