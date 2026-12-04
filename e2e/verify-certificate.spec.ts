import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// G-06: anyone can check a certificate code, signed out (the preview talks to staging).
test('verify a certificate: an unknown code says so plainly', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/verify/WMT-ZZZZ-ZZ');
  await checkScreen(page, testInfo, seen, 'verify-certificate', /No certificate with this code|We couldn't check it just now/);
});
