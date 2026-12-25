import { expect, test } from '@playwright/test';

test('public crawler files are served as files, not the SPA', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  expect(robots.headers()['content-type']).toContain('text/plain');
  expect(await robots.text()).toContain('Sitemap: https://wemovetomorrow.com/sitemap.xml');
  expect(await robots.text()).not.toMatch(/Disallow:\s*\/\s*$/m);
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  expect(sitemap.headers()['content-type']).toMatch(/xml/);
  const xml = await sitemap.text();
  for (const path of ["/","/about","/how-it-works","/rules","/manifesto","/privacy","/terms","/contact"]) {
    expect(xml).toContain('<loc>https://wemovetomorrow.com' + path + '</loc>');
  }
  expect(xml).not.toContain('/dev/');
});

test('staging preview is explicitly noindex', async ({ request }) => {
  test.skip(!process.env.PREVIEW_URL, 'Requires staging preview build');
  const url = new URL(process.env.PREVIEW_URL!);
  // AP-04: the local run (e2e-local.yml) serves a staging build from 127.0.0.1, so it checks this too.
  const staging = url.hostname.endsWith('.wmt-v2.pages.dev') || process.env.VITE_WMT_BUILD === 'staging';
  test.skip(!staging, 'Requires a staging build');
  const response = await request.get('/');
  expect(response.ok()).toBe(true);
  expect(await response.text()).toMatch(/<meta[^>]*name="robots"[^>]*content="noindex"[^>]*>/);
});
