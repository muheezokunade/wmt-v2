import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// CERT-PDF (#27, Reviewer 19 Dec): "Save as PDF or print" did nothing in the iPhone home-screen app
// (window.print). The certificate is now made as a picture on the phone, over Muheez's background, in
// the Reviewer's layout. Here, in each look: Save as picture gives a PNG file of the full certificate
// (1491 x 1055). The picture is kept with the screenshots, so the Reviewer can look at it.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`CERT-PDF: Save as picture gives the certificate as a PNG in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width; the picture is the same at every width');
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/certificates/c1?member');
    // N-102: the screen shows the picture she'll share.
    await expect(page.getByRole('img', { name: /^Certificate: Yellow belt, for / })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible(); // a browser tab, not the home-screen app

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save as picture' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('WMT certificate WMT-DEV-C1.png');
    const path = `test-results/screens/${testInfo.project.name}/certificate-yellow-${look}.png`;
    await file.saveAs(path);
    const png = readFileSync(path);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1491, 1055]); // width and height from the PNG header
    expect(png.length).toBeGreaterThan(200_000); // the background, not a blank canvas
  });
}
