import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

// MY-PROGRESS: the PDF is made on the phone (window.print is ignored by an iPhone home-screen app). Safari's engine and
// Chromium: Save as PDF gives a real file with one page for each page of the report. Made-up member, the preview page.
test.use({ serviceWorkers: 'block' });

for (const look of ['dawn', 'dusk'] as const) {
  test(`My progress: Save as PDF makes the report's six pages, in ${look}`, async ({ page }, testInfo) => {
    test.skip(!['390', 'iphone'].includes(testInfo.project.name), 'one phone width in each engine');
    test.setTimeout(90_000);
    await page.addInitScript((l) => localStorage.setItem('wmt.look', l), look);
    await page.goto('/dev/progress');
    await expect(page.getByRole('heading', { name: 'Maryam, this was your January' })).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Save as PDF' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('WMT-My-progress-January-2027.pdf');
    const pdf = await readFile((await download.path())!);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page /g)).toHaveLength(6);
    // Every page the same length (Reviewer, #830 15:29): one MediaBox for all six.
    expect(new Set(pdf.toString('latin1').match(/\/MediaBox \[[^\]]+\]/g)).size).toBe(1);
    // Every page is a real picture, not an empty one: a page of the report is never smaller than 20 KB as a JPEG.
    const sizes = [...pdf.toString('latin1').matchAll(/\/Subtype \/Image .*?\/Length (\d+)/g)].map((m) => Number(m[1]));
    expect(sizes).toHaveLength(6);
    for (const size of sizes) expect(size).toBeGreaterThan(20_000);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
