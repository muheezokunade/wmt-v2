import { test, type Locator, type Page } from '@playwright/test';

/**
 * TAP-PROBE (Reviewer, #830 27 Dec 11:13): second-tap.iphone.spec.ts:63 dropped a quick tap now and then in WebKit. The same
 * steps, with every tap logged: where it went down and up, what was under the finger, how long after the last tap, whether
 * the guard in lib/secondTap.ts dropped the click (it stops it at window capture, so document never sees it), and whether
 * the page moved between down and up. Probe only: never merged.
 */
const PERSON = 450;
const middle = async (on: Locator) => { const box = (await on.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
const tap = async (page: Page, on: Locator) => {
  await on.scrollIntoViewIfNeeded();
  let at = await middle(on);
  for (let before = { x: -1, y: -1 }; before.x !== at.x || before.y !== at.y;) { before = at; await page.waitForTimeout(60); at = await middle(on); }
  const box = (await on.boundingBox())!;
  await page.evaluate(([y, top, bottom]) => {
    const w = window as unknown as { __mark: () => void; __ev: unknown[] };
    w.__mark();
    const vv = window.visualViewport!;
    w.__ev.push({ k: 'aim', y: Math.round(y), top: Math.round(top), bottom: Math.round(bottom), innerH: innerHeight, clientH: document.documentElement.clientHeight,
      vvH: Math.round(vv.height), vvTop: Math.round(vv.offsetTop), scale: vv.scale, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      scrollY: Math.round(scrollY), under: (() => { const el = document.elementFromPoint(innerWidth / 2, y); return el ? el.tagName + ':' + (el.textContent ?? '').trim().slice(0, 24) : '-'; })() });
  }, [at.y, box.y, box.y + box.height] as const);
  await page.touchscreen.tap(at.x, at.y);
  return at;
};

test('probe: thirteen quick ticks, every tap logged', async ({ page }, info) => {
  await page.addInitScript(() => {
    type Ev = Record<string, unknown>;
    const w = window as unknown as { __ev: Ev[]; __down: Element | null; __mark: () => void; __last: { at: number; x: number; y: number; on: Element | null } | null };
    w.__ev = []; w.__down = null; w.__last = null;
    const pick = (t: EventTarget | null) => (t instanceof Element ? (t.closest('button, a, label, input, select, textarea, summary, [role="button"]') ?? t) : null);
    const name = (el: Element | null) => (el ? `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}` : '-');
    let scrolls = 0;
    w.__mark = () => { scrolls = 0; };
    window.addEventListener('scroll', () => { scrolls += 1; }, true);
    window.addEventListener('pointerdown', (e) => {
      const on = pick(e.target);
      const l = w.__last;
      const again = l !== null && e.timeStamp - l.at < 400 && Math.abs(e.clientX - l.x) < 24 && Math.abs(e.clientY - l.y) < 24;
      w.__ev.push({ k: 'down', t: Math.round(e.timeStamp), x: Math.round(e.clientX), y: Math.round(e.clientY), on: name(on), gap: l ? Math.round(e.timeStamp - l.at) : null,
        dist: l ? Math.round(Math.max(Math.abs(e.clientX - l.x), Math.abs(e.clientY - l.y))) : null, guardIgnores: again && on !== l!.on, scrollY: Math.round(window.scrollY) });
      w.__last = { at: e.timeStamp, x: e.clientX, y: e.clientY, on: again && on !== l!.on ? l!.on : on };
      w.__down = on;
    }, true);
    window.addEventListener('pointerup', (e) => {
      w.__ev.push({ k: 'up', t: Math.round(e.timeStamp), on: name(pick(e.target)), downConnected: w.__down?.isConnected ?? null, scrollsSinceMark: scrolls, scrollY: Math.round(window.scrollY),
        under: name(pick(document.elementFromPoint(e.clientX, e.clientY))) });
    }, true);
    window.addEventListener('pointercancel', () => { w.__ev.push({ k: 'cancel' }); }, true);
    window.addEventListener('click', (e) => { w.__ev.push({ k: 'click', on: name(pick(e.target)), detail: e.detail }); }, true);
    document.addEventListener('click', () => { w.__ev.push({ k: 'passed' }); }, true);
  });
  await page.goto('/dev/today?moved&at=12:00');
  const undone = page.getByRole('checkbox', { checked: false });
  const done = page.getByRole('checkbox', { checked: true });
  await page.getByRole('button', { name: /^\d+ done/ }).click();
  for (let i = 0; i < 2; i += 1) {
    await page.waitForTimeout(PERSON); await done.first().click();
    await page.waitForTimeout(PERSON); await page.getByRole('button', { name: 'Yes, uncheck it' }).click();
  }
  await page.waitForTimeout(PERSON);
  await page.evaluate(() => { (window as unknown as { __ev: unknown[] }).__ev = []; });
  let failed: string | null = null;
  for (let i = 0; i < 13 && !failed; i += 1) {
    await tap(page, undone.first());
    const yes = page.getByRole('button', { name: 'Yes, Alhamdulillah' });
    try { await yes.waitFor({ timeout: 3000 }); } catch { failed = `the sheet for action ${i + 1}`; break; }
    await page.waitForTimeout(PERSON - 130);
    await tap(page, yes);
    try { await yes.waitFor({ state: 'detached', timeout: 3000 }); } catch { failed = `the answer for action ${i + 1}`; break; }
    await page.waitForTimeout(PERSON - 130);
  }
  const ev = await page.evaluate(() => (window as unknown as { __ev: Record<string, unknown>[] }).__ev);
  const downs = ev.filter((e) => e.k === 'down') as Array<{ gap: number | null; dist: number | null }>;
  const near = downs.filter((d) => d.dist !== null && d.dist < 24);
  const aims = ev.filter((e) => e.k === 'aim') as Array<{ y: number; bottom: number; innerH: number; vvH: number; scale: number; scrollW: number }>;
  console.log(`TAPPROBE ${JSON.stringify({ build: process.env.PROBE_BUILD, run: info.repeatEachIndex, failed, taps: downs.length,
    quickest: Math.min(...downs.filter((d) => d.gap !== null).map((d) => d.gap!)), sameSpot: near.map((d) => d.gap),
    offscreen: aims.filter((a) => a.y > a.vvH).length, partlyHidden: aims.filter((a) => a.bottom > a.vvH).length,
    viewports: [...new Set(aims.map((a) => `${a.innerH}/${a.vvH}@${a.scale} w${a.scrollW}`))] })}`);
  if (failed) console.log(`TAPPROBE-FAIL ${JSON.stringify(ev.slice(-10))}`);
});
