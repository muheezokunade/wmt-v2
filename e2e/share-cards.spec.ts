import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// CARD-02 (docs/design/share-cards-v2), made-up members and numbers, no sign-in.
// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

test.describe('the pictures', () => {
  // The test reads each card's own blob: URL with fetch to check it's a PNG, which the Content-Security-Policy
  // (AUD-07) rightly refuses: the app never does. So only these two run without the policy.
  test.use({ bypassCSP: true });
  test.slow();

  for (const photo of ['sky', 'bright'] as const) {
    test(`every share card is a 1080×1920 PNG its words can be read on, over ${photo === 'sky' ? 'the app’s sky' : 'a very bright photo'}`, async ({ page }, testInfo) => {
      const seen = watch(page);
      await page.goto(`/dev/share-cards?photo=${photo}`);
      const cards = page.locator('figure img');
      await expect(cards).toHaveCount(33, { timeout: 60_000 });
      for (const card of await cards.all()) {
        const found = await card.evaluate(async (image: HTMLImageElement) => {
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = 1080;
          canvas.height = 1920;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          // The label's teal, found by its colour, against what's beside it: the left margin on the same line.
          const { data } = ctx.getImageData(0, 0, 1080, 1920);
          const at = (x: number, y: number) => [0, 1, 2].map((i) => data[(y * 1080 + x) * 4 + i]!);
          const lum = (rgb: number[]) => {
            const [r, g, b] = rgb.map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const teal = [47, 191, 159];
          let label = 0;
          for (let y = 200; y < 1800 && !label; y += 1) {
            for (let x = 64; x < 300; x += 1) if (at(x, y).every((c, i) => Math.abs(c - teal[i]!) < 4)) { label = y; break; }
          }
          const worst = Math.max(...[10, 30, 50].map((x) => lum(at(x, label + 12))), ...[1030, 1050, 1070].map((x) => lum(at(x, label + 12))));
          return {
            type: (await fetch(image.src)).headers.get('content-type'), size: [image.naturalWidth, image.naturalHeight],
            label, contrast: (lum(teal) + 0.05) / (worst + 0.05),
          };
        });
        const name = (await card.getAttribute('alt')) ?? 'share card';
        expect(found, name).toMatchObject({ type: 'image/png', size: [1080, 1920] });
        expect(found.label, `${name}: its label`).toBeGreaterThan(240);
        // The design's own skies are 3:1 or better there; a photo is darkened until it's 4.5:1.
        expect(found.contrast, `${name}: the label against ${photo}`).toBeGreaterThanOrEqual(photo === 'sky' ? 2.9 : 4.4);
      }
      await checkScreen(page, testInfo, seen, `share-cards-${photo}`, 'Share cards');
    });
  }
});

async function phoneThatShares(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', {
      value: async ({ files }: { files: File[] }) => {
        const picture = await createImageBitmap(files[0]!);
        document.documentElement.dataset.sharedImage = `${files[0]!.type} ${picture.width}x${picture.height}`;
      },
    });
  });
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`CARD-02: share sheet screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await phoneThatShares(page);
    await page.goto('/dev/weekly-story');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Share your card' });
    const card = sheet.getByRole('img', { name: /^Your card: MY WEEK · 23 TO 29 NOV\. 5\/7/ });
    await expect(card).toBeVisible();
    // Share is in reach without scrolling, on the smallest screen too.
    await expect(sheet.getByRole('button', { name: 'Share', exact: true })).toBeInViewport({ ratio: 1 });
    // The whole card shows, above the buttons and the right shape.
    const picture = (await card.boundingBox())!;
    const share = (await sheet.getByRole('button', { name: 'Share', exact: true }).boundingBox())!;
    expect(picture.y + picture.height).toBeLessThanOrEqual(share.y);
    expect(picture.width / picture.height).toBeCloseTo(9 / 16, 1);
    await checkScreen(page, testInfo, seen, `share-sheet-${look}`);

    // Her photo: it changes the card, and nothing leaves the phone.
    const before = await card.getAttribute('src');
    const sent: string[] = [];
    page.on('request', (r) => { if (/^https?:/.test(r.url())) sent.push(`${r.method()} ${r.url()}`); });
    await sheet.locator('input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGP4/+EEVsQwkBIAOpCCUbuPmzAAAAAASUVORK5CYII=', 'base64') });
    await expect(sheet.getByRole('button', { name: 'Remove your photo' })).toBeVisible();
    await expect.poll(() => card.getAttribute('src')).not.toBe(before);
    await page.evaluate(axe);
    expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
      rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
    })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`))).toEqual([]);
    await checkScreen(page, testInfo, seen, `share-sheet-photo-${look}`);
    expect(sent, 'requests made after choosing a photo').toEqual([]);
    await sheet.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-shared-image', 'image/png 1080x1920');
    await expect(sheet).toHaveCount(0);
  });
}

test('a file that isn’t a picture leaves the card as it was', async ({ page }) => {
  await page.goto('/dev/weekly-story');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Share your card' });
  await expect(sheet.getByRole('img')).toBeVisible();
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(sheet.getByRole('alert')).toHaveText("We couldn't open that photo. Try another one.");
  await expect(sheet.getByRole('img')).toBeVisible();
});
