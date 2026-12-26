import { expect, test } from '@playwright/test';

test('the five weekly cards fit, share a public summary and retain answers while navigating', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', {
      value: ({ files, text }: { files: File[]; text: string }) => {
        const file = files[0];
        document.documentElement.dataset.sharedImage = file?.size ? file.type : '';
        document.documentElement.dataset.sharedText = text;
        return Promise.resolve();
      },
    });
  });
  await page.goto('/dev/weekly-story');
  const fits = () => page.locator('section[aria-label="Weekly story"]').evaluate(
    (element) => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth,
  );
  await expect(page.getByText(/your best day was Tuesday/i)).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Your family averaged 82%.')).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('I walked with my family after Asr.')).toBeVisible();
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Share your card' });
  await expect(sheet.getByRole('img', { name: /^Your card: MY WEEK/ })).toBeVisible();
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-shared-image', 'image/png');
  await expect(page.locator('html')).toHaveAttribute('data-shared-text', 'We Move Tomorrow');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByLabel('What worked?', { exact: true }).fill('Made time to walk.');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByLabel('What is one change you’ll make next week?', { exact: true })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: /card 4:/i }).click();
  await expect(page.getByLabel('What worked?', { exact: true })).toHaveValue('Made time to walk.');
  await page.getByRole('link', { name: 'Close weekly story' }).click();
  await expect(page).toHaveURL(/\/dev\/today$/);
  expect(errors).toEqual([]);
});

// N-20: on a wide screen the sky once showed a stray sliver of skyline beside the column, and later was gone altogether.
for (const look of ['dawn', 'dusk']) {
  test(`the week opens under a clean sky in ${look}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('wmt.look', value), look);
    await page.goto('/dev/weekly-story');
    test.skip((await page.locator('html').getAttribute('data-look')) !== look, 'this build has Looks off (VITE_LOOKS)');
    await expect(page.getByText(/your best day was Tuesday/i)).toBeVisible();
    // Only the sky: the words and buttons would count as edges.
    await page.addStyleTag({ content: 'section[aria-label="Weekly story"] * { visibility: hidden !important; } section[aria-label="Weekly story"] *::before { visibility: visible !important; }' });
    await page.waitForLoadState('networkidle');
    const shot = (await page.screenshot({ clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: 400 } })).toString('base64');
    const { sky, step } = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const draw = canvas.getContext('2d')!;
      draw.drawImage(image, 0, 0);
      const { data: px } = draw.getImageData(0, 0, image.width, image.height);
      const apart = (a: number, b: number) => Math.max(...[0, 1, 2].map((c) => Math.abs(px[a + c]! - px[b + c]!)));
      const at = (x: number, y: number) => (y * image.width + x) * 4;
      const ground = at(5, 390);
      let step = 0;
      for (let y = 0; y < 390; y += 3) for (let x = 0; x + 8 < image.width; x += 4) step = Math.max(step, apart(at(x, y), at(x + 8, y)));
      return { sky: Math.min(...[5, image.width >> 1, image.width - 6].map((x) => apart(at(x, 90), ground))), step };
    }, shot);
    expect(sky, 'the sky shows at both edges and in the middle').toBeGreaterThan(5);
    expect(step, 'nothing in it has an edge').toBeLessThan(20);
  });
}
