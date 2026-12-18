import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// SALAH-LOC (Muheez, 18 Dec): prayer times from the phone's location, in Settings → Prayer times, at 390 px in Plain,
// Dawn and Dusk. A synthetic member; every request is answered here (Supabase and Aladhan), and the phone's position
// is a mocked one in Lagos. Checks that only a rounded position goes to Aladhan and to the database, and that a refused
// permission changes nothing.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;
const SPACE = { id: '5a100000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
// A position with more decimals than may ever leave the phone.
const HERE = { latitude: 6.524379, longitude: 3.379206 };

type Seen = { aladhan: string[]; saved: unknown[]; location: { lat: number; lng: number; label: string; tz: string } | null };

async function noAxeViolations(page: Page) {
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (c: Document) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run(document))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`));
  expect(violations).toEqual([]);
}

async function signedIn(page: Page, look: string, seen: Seen) {
  const user = { id: '5a100000-0000-4000-8000-0000000000e1', email: 'salah-loc-browser@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: user.role })).toString('base64url'), 'test'].join('.');
  await page.addInitScript(({ user, jwt, expires, look }) => {
    localStorage.setItem('wmt.remember_until', String(expires * 1000));
    localStorage.setItem('wmt-auth', JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user }));
    localStorage.setItem('wmt.look', look);
  }, { user, jwt, expires, look });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: user, headers: cors }));
  await page.route('https://api.aladhan.com/**', async (route) => {
    seen.aladhan.push(route.request().url());
    await route.fulfill({ status: 200, headers: cors, json: { data: { timings: { Fajr: '05:31', Dhuhr: '12:40', Asr: '15:58', Maghrib: '18:39', Isha: '19:51' }, meta: { timezone: 'Africa/Lagos' } } } });
  });
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const endpoint = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
    let value: unknown = req.headers().accept?.includes('object+json') ? null : [];
    if (endpoint.endsWith('/memberships')) value = [{ role: 'member', space: SPACE }];
    if (endpoint.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2027-01-04T08:00:00Z' };
    if (endpoint.endsWith('/profiles')) value = { id: user.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', prayer_city: null, prayer_country: null, prayer_method: 3, created_at: '2026-12-01T09:00:00Z' };
    if (endpoint.endsWith('/prayer_locations')) value = seen.location;
    if (endpoint.endsWith('/rpc/save_prayer_location')) {
      const body = req.postDataJSON() as { p_lat: number; p_lng: number; p_tz: string };
      seen.saved.push(body); seen.location = { lat: body.p_lat, lng: body.p_lng, label: 'Near you', tz: body.p_tz }; value = null;
    }
    if (endpoint.endsWith('/rpc/clear_prayer_location')) { seen.location = null; value = null; }
    await route.fulfill({ status: 200, json: value, headers: cors });
  });
}

async function looksRight(page: Page, look: string) {
  const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
  if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
  else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
}

for (const look of LOOKS) {
  test(`SALAH-LOC: Use my location in Settings, rounded, in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'SALAH-LOC runs at 390 px');
    const watched = watch(page);
    const seen: Seen = { aladhan: [], saved: [], location: null };
    // The phone's answer: a position in Lagos with more decimals than may ever leave the phone. Given directly, so the
    // test is about our code, not the browser's own location plumbing (which never answers in CI's headless browser).
    await page.addInitScript((here) => {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
        getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void, _fail: unknown, options?: { enableHighAccuracy?: boolean }) => {
          (window as unknown as { __askedHigh?: boolean }).__askedHigh = Boolean(options?.enableHighAccuracy);
          ok({ coords: here });
        },
      } });
    }, HERE);
    await signedIn(page, look, seen);
    await page.goto('/you/settings');
    await looksRight(page, look);
    const section = page.getByRole('region', { name: 'Prayer times' });
    await expect(section).toContainText('Your location is used only to work out prayer times.');
    await section.getByRole('button', { name: 'Use my location' }).click();
    await expect(section.getByRole('status')).toContainText('Using your location: Near you · Lagos time');
    expect(await page.evaluate(() => (window as unknown as { __askedHigh?: boolean }).__askedHigh)).toBe(false);
    // Only 2 decimals ever left the phone: to Aladhan, and to our database.
    expect(seen.aladhan.some((u) => u.includes('/v1/timings/') && u.includes('latitude=6.52&longitude=3.38&method=3'))).toBe(true);
    expect(seen.aladhan.join(' ')).not.toMatch(/6\.524|3\.379/);
    expect(seen.saved).toEqual([{ p_lat: 6.52, p_lng: 3.38, p_tz: 'Africa/Lagos' }]);
    await checkScreen(page, testInfo, watched, `salah-loc-settings-${look}`);
    await noAxeViolations(page);
  });

  test(`SALAH-LOC: location refused, nothing changes, in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'SALAH-LOC runs at 390 px');
    const watched = watch(page);
    const seen: Seen = { aladhan: [], saved: [], location: null };
    // No permission granted: the browser refuses.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
        getCurrentPosition: (_ok: unknown, fail: (e: { code: number }) => void) => fail({ code: 1 }),
      } });
    });
    await signedIn(page, look, seen);
    await page.goto('/you/settings');
    await looksRight(page, look);
    const section = page.getByRole('region', { name: 'Prayer times' });
    await section.getByRole('button', { name: 'Use my location' }).click();
    await expect(section.getByRole('alert')).toContainText('Location is turned off for WMT. Type your city instead');
    expect(seen.saved).toEqual([]);
    await expect(section.getByLabel('Or type your city')).toBeEditable();
    await checkScreen(page, testInfo, watched, `salah-loc-refused-${look}`);
    await noAxeViolations(page);
  });
}
