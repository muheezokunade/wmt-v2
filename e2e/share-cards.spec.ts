import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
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

  for (const photo of ['sunrise', 'day', 'dusk', 'bright'] as const) {
    test(`every share card is a 1080×1920 PNG its words can be read on, over ${photo === 'bright' ? 'a very bright photo' : `the ${photo} sky`}`, async ({ page }, testInfo) => {
      const seen = watch(page);
      await page.goto(`/dev/share-cards?photo=${photo}`);
      const cards = page.locator('figure img');
      await expect(cards).toHaveCount(34, { timeout: 60_000 });
      for (const card of await cards.all()) {
        const found = await card.evaluate(async (image: HTMLImageElement, colour: number[]) => {
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = 1080;
          canvas.height = 1920;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          // The label, found by its colour, against what's just to the left of it on the same line.
          const { data } = ctx.getImageData(0, 0, 1080, 1920);
          const at = (x: number, y: number) => [0, 1, 2].map((i) => data[(y * 1080 + x) * 4 + i]!);
          const lum = (rgb: number[]) => {
            const [r, g, b] = rgb.map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          let label = 0;
          let left = 0;
          for (let y = 360; y < 1800 && !label; y += 1) { // under the name and logo (N-56)
            for (let x = 40; x < 1040; x += 1) if (at(x, y).every((c, i) => Math.abs(c - colour[i]!) < 4)) { label = y; left = x; break; }
          }
          const against = [14, 20, 26].map((d) => lum(at(left - d, label + 12))).map((l) => (Math.max(l, lum(colour)) + 0.05) / (Math.min(l, lum(colour)) + 0.05));
          return {
            type: (await fetch(image.src)).headers.get('content-type'), size: [image.naturalWidth, image.naturalHeight],
            label, contrast: Math.min(...against),
          };
        }, { sunrise: [6, 74, 64], day: [6, 74, 64], dusk: [79, 216, 186], bright: [47, 191, 159] }[photo]);
        const name = (await card.getAttribute('alt')) ?? 'share card';
        expect(found, name).toMatchObject({ type: 'image/png', size: [1080, 1920] });
        expect(found.label, `${name}: its label`).toBeGreaterThan(384);
        expect(found.contrast, `${name}: the label against ${photo}`).toBeGreaterThanOrEqual(4.4);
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

    // CARD-NO-PHOTO: the app's three skies, and the one picked last is the one it opens in.
    await expect(sheet.getByRole('group', { name: 'Card style' }).getByRole('button')).toHaveText(['Sunrise', 'Day', 'Dusk', 'Add your photo']);
    const sunrise = await card.getAttribute('src');
    await sheet.getByRole('button', { name: 'Dusk' }).click();
    await expect(sheet.getByRole('button', { name: 'Dusk' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => card.getAttribute('src')).not.toBe(sunrise);
    await expect(card).toBeVisible();

    // Her photo: it changes the card, and nothing leaves the phone.
    const before = await card.getAttribute('src');
    const sent: string[] = [];
    page.on('request', (r) => { if (/^https?:/.test(r.url())) sent.push(`${r.method()} ${r.url()}`); });
    await sheet.locator('input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGP4/+EEVsQwkBIAOpCCUbuPmzAAAAAASUVORK5CYII=', 'base64') });
    await expect(sheet.getByRole('button', { name: 'Change your photo' })).toBeVisible();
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

// A phone opens its share sheet only just after a tap. The picture is drawn before the tap, so a slow connection
// can't use that time up (Claude 5's review of #523): here the sky takes 6 seconds to arrive.
for (const from of ['weekly story', 'ayah'] as const) {
  test(`sharing from the ${from} still works on a slow connection`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'the same at every width');
    test.slow();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      Object.defineProperty(navigator, 'share', {
        value: () => {
          if (!navigator.userActivation.isActive) return Promise.reject(new DOMException('too late', 'NotAllowedError'));
          document.documentElement.dataset.shared = 'yes';
          return Promise.resolve();
        },
      });
    });
    await page.route(/\/img\/(theme|sign-in)/, async (route) => { await new Promise((r) => setTimeout(r, 6000)); await route.continue(); });
    await page.goto(from === 'ayah' ? '/dev/quran/share?ayah=112:1' : '/dev/weekly-story');
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Share your card' });
    const send = sheet.getByRole('button', { name: 'Share', exact: true });
    await expect(send).toBeDisabled();
    await expect(send).toBeEnabled({ timeout: 20_000 });
    await send.click();
    await expect(page.locator('html')).toHaveAttribute('data-shared', 'yes');
  });
}

test('a 48-megapixel photo goes behind the card, and Escape closes the card before the ayah', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'the same at every width');
  test.slow();
  await page.goto('/dev/quran/share?ayah=112:1');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Share your card' });
  const card = sheet.getByRole('img');
  await expect(card).toBeVisible();
  const before = await card.getAttribute('src');
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: bigPhoto(8064, 6048) });
  await expect(sheet.getByRole('button', { name: 'Remove your photo' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await card.count()) ? card.getAttribute('src') : before, { timeout: 20_000 }).not.toBe(before);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Al-Ikhlas, ayah 1' })).toBeVisible();
});

/** A plain grey PNG of any size, made here: a few kilobytes as a file, 195 MB once it's opened. */
function bigPhoto(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
    const check = Buffer.alloc(4); check.writeUInt32BE(crc(body));
    return Buffer.concat([size, body, check]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 0;
  const rows = Buffer.alloc((width + 1) * height, 170);
  for (let y = 0; y < height; y += 1) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
