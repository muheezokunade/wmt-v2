import { test, type Page } from '@playwright/test';

// PROBE ONLY (never merged): what WebKit does on #981's two Safari-only failures. Logs, asserts nothing.
const T = { Fajr: '05:41', Dhuhr: '12:52', Asr: '16:14', Maghrib: '18:49', Isha: '20:01' };
const C = { Fajr: '06:10', Dhuhr: '12:55', Asr: '16:20', Maghrib: '18:55', Isha: '20:05' };
const watch = (page: Page, tag: string) => {
  page.on('pageerror', (e) => console.log(`${tag} pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`${tag} console ${m.type()} ${m.text().slice(0, 160)}`); });
};

test('located late: the done group and Fajr over time', async ({ page }, info) => {
  const tag = `L${info.repeatEachIndex}`;
  watch(page, tag);
  await page.route(/api\.aladhan\.com/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: { timings: /timingsByCity/.test(r.request().url()) ? C : T, meta: { timezone: 'Africa/Lagos' } } }) }));
  page.on('request', (r) => { if (/aladhan/.test(r.url())) console.log(`${tag} request ${r.url().replace(/\?.*/, '').slice(-40)}`); });
  const t0 = Date.now();
  await page.goto('/dev/today?at=12:00&located=late');
  const d = page.getByRole('button', { name: /^\d+ done/ });
  console.log(`${tag} loaded at ${Date.now() - t0} ms`);
  await d.click();
  console.log(`${tag} clicked at ${Date.now() - t0} ms`);
  let last = '';
  for (let k = 0; k < 24; k += 1) {
    const s = await page.evaluate(() => {
      const done = [...document.querySelectorAll('button')].find((b) => /^\d+ done/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
      const fajr = document.querySelector('[data-task="salah-fajr"]');
      return `${done?.getAttribute('aria-expanded')} | fajr: ${fajr ? fajr.getAttribute('aria-label') : 'none'} | rows ${document.querySelectorAll('[data-task]').length} | heads ${[...document.querySelectorAll('section[aria-label]')].map((x) => x.getAttribute('aria-label')).join('/')}`;
    });
    if (s !== last) console.log(`${tag} ${Date.now() - t0} ms: ${s}`);
    last = s;
    await page.waitForTimeout(250);
  }
});

test('second-tap :147: what the first tap on the open row does', async ({ page }, info) => {
  const tag = `S${info.repeatEachIndex}`;
  watch(page, tag);
  await page.route(/api\.aladhan\.com/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: { timings: T, meta: { timezone: 'Africa/Lagos' } } }) }));
  await page.goto('/dev/today?at=12:00');
  const d = page.getByRole('button', { name: /^\d+ done/ });
  await d.click();
  const open = page.getByRole('checkbox', { checked: false }).first();
  await open.scrollIntoViewIfNeeded();
  const id = await open.getAttribute('data-task');
  let box = (await open.boundingBox())!;
  for (let k = 0; k < 6; k += 1) { console.log(`${tag} expanded=${await d.getAttribute('aria-expanded')} open=${id} y=${Math.round(box.y)}`); await page.waitForTimeout(60); box = (await open.boundingBox())!; }
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const under = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y)?.closest('[data-task],button'); return e ? `${e.getAttribute('data-task') ?? ''} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 40)}` : 'nothing'; }, at);
  console.log(`${tag} tapping at y=${Math.round(at.y)} on: ${under}`);
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(800);
  const dialog = page.getByRole('dialog');
  console.log(`${tag} after tap: dialogs=${await dialog.count()} ${await dialog.count() ? (await dialog.first().innerText()).replace(/\s+/g, ' ').slice(0, 120) : ''}`);
});
