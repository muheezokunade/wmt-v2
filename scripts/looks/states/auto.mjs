/**
 * Auto, in a real browser, on the production build (LOOKS_BUILD_URL): the dev server adds its styles with JavaScript,
 * so only a build shows what a member's first frame looks like.
 *   VITE_LOOKS=true npx vite build --outDir /tmp/looks-build && npx vite preview --outDir /tmp/looks-build --host 127.0.0.1 --port 5176
 */
import { expect } from '@playwright/test';
import sharp from 'sharp';
import { launch, open, origins, report, save, widths } from './harness.mjs';

const origin = process.env.LOOKS_BUILD_URL ?? 'http://127.0.0.1:5176';
origins.build = origin;
const engine = process.env.LOOKS_ENGINE ?? 'chromium';
const browser = await launch(engine);
const rows = [];
const BAR = { plain: '#ffffff', dawn: '#f6f1e8', dusk: '#141118' };
const prayers = { fajr: '05:34', maghrib: '18:28', tz: 'Africa/Lagos' };
const lagos = (time) => new Date(`2026-12-16T${time}+01:00`);
async function check(state, width, look, run) {
  const problems = [];
  try { await run(problems); } catch (error) { problems.push(error.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 6).join(' ')); }
  rows.push({ state, width, look, problems });
}
const remember = (value) => `localStorage.setItem('wmt.look.prayers', '${JSON.stringify(value)}')`;
const looks = async (page, look) => {
  await expect(page.locator('html')).toHaveAttribute('data-look', look, { timeout: 10_000 }); // Real time: the first page in Safari's engine is slow to start.
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', BAR[look]);
};
/** Counts view transitions and keeps the length of the last fade. */
const watchFade = () => {
  window.__fades = [];
  const start = document.startViewTransition?.bind(document);
  if (!start) return;
  document.startViewTransition = (update) => {
    const transition = start(update);
    const fade = { ms: null };
    window.__fades.push(fade);
    void transition.ready.then(() => {
      fade.ms = document.getAnimations().filter((a) => /view-transition-(old|new)/.test(a.effect?.pseudoElement ?? ''))
        .map((a) => a.effect.getComputedTiming().duration);
    });
    return transition;
  };
};

for (const width of widths([390, 1440])) {
  // A member who never chose starts in Auto. One who picked Plain keeps it, by day and by night, after a reload too.
  for (const [chosen, time, look] of [[null, '12:00:00', 'dawn'], [null, '21:00:00', 'dusk'], ['plain', '12:00:00', 'plain'], ['plain', '21:00:00', 'plain']]) {
    await check(`${chosen ? 'picked Plain' : 'never chose'}, opened at ${time.slice(0, 5)}`, width, look, async () => {
      const { ctx, page } = await open(browser, { origin, pathname: '/dev/today', look: null, width, now: lagos(time) });
      try {
        if (chosen) await page.evaluate((value) => localStorage.setItem('wmt.look', value), chosen);
        for (let i = 0; i < 2; i += 1) { await page.reload({ waitUntil: 'networkidle' }); await looks(page, look); }
        const saved = await page.evaluate(() => localStorage.getItem('wmt.look'));
        if (saved !== chosen) throw new Error('the saved choice became ' + saved);
      } finally { await ctx.close(); }
    });
  }
  for (const [name, before, after, from, to] of [
    ['Fajr', '05:33:20', 60, 'dusk', 'dawn'], ['Maghrib', '18:27:20', 60, 'dawn', 'dusk'],
  ]) for (const reducedMotion of ['no-preference', 'reduce']) {
    await check(`${name} passes while the app is open${reducedMotion === 'reduce' ? ', Reduce motion' : ''}`, width, `${from} to ${to}`, async (problems) => {
      const { ctx, page, errors } = await open(browser, {
        origin, pathname: '/dev/today', look: 'auto', width, reducedMotion, clock: 'run', now: lagos(before), init: remember(prayers),
      });
      try {
        await page.evaluate(watchFade);
        await looks(page, from);
        await page.clock.runFor(20_000); // Still before the time.
        await looks(page, from);
        await page.clock.runFor(after * 1000); // The minute's check has run since the time passed.
        await looks(page, to);
        await page.waitForTimeout(700);
        const fades = await page.evaluate(() => window.__fades);
        const has = await page.evaluate(() => typeof document.startViewTransition === 'function');
        if (reducedMotion === 'reduce' && fades.length) problems.push('faded with Reduce motion on');
        if (reducedMotion !== 'reduce' && has && (fades.length !== 1 || !fades[0].ms?.length || fades[0].ms.some((ms) => ms !== 400))) problems.push('fade was ' + JSON.stringify(fades));
        // The fade's length is checked above; a slow runner may take longer to paint its end.
        await page.waitForFunction(() => !document.documentElement.hasAttribute('data-look-transition'), null, { timeout: 4000 }).catch(() => problems.push('the fade marker stayed'));
        // Playwright blocks the service worker by answering register() with nothing, which no browser does.
        problems.push(...errors.filter((e) => !/reading 'waiting'|\.waiting'\)|registration\.waiting|r\.waiting/.test(e)).map((e) => 'page error ' + e));
      } finally { await ctx.close(); }
    });
  }

  // The first frame after a reload. With no saved prayer times the switch is at 06:00.
  for (const [time, look, saved] of [['05:59:30', 'dusk', null], ['06:01:00', 'dawn', null], ['05:33:30', 'dusk', prayers], ['05:34:30', 'dawn', prayers]]) {
    await check(`first frame of a reload at ${time.slice(0, 5)}${saved ? ', Fajr saved as 05:34' : ', no saved times'}`, width, look, async (problems) => {
      const { ctx, page } = await open(browser, {
        origin, pathname: '/dev/today', look: 'auto', width, now: lagos('12:00:00'), init: saved ? remember(saved) : undefined,
      });
      try {
        await page.clock.setFixedTime(lagos(time));
        // Every frame the browser paints from here on, with the app's code held back so the first one lasts.
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await ctx.route(/\.js(\?|$)/, async (route) => { await held; await route.continue().catch(() => undefined); });
        const frames = [];
        // Paint the old page magenta, so a last frame of it can't be taken for the new page's first.
        await page.evaluate(() => { const old = document.createElement('div'); old.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#f0f'; document.body.append(old); });
        await page.waitForTimeout(100);
        const cdp = engine === 'chromium' ? await ctx.newCDPSession(page) : null;
        cdp?.on('Page.screencastFrame', ({ data, sessionId }) => { frames.push(Buffer.from(data, 'base64')); void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined); });
        await cdp?.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
        await page.reload({ waitUntil: 'commit' });
        await page.waitForTimeout(600);
        const first = await page.screenshot();
        await save(`${engine}-${width}-first-frame-${time.slice(0, 5).replace(':', '')}-${saved ? 'saved' : 'default'}`, first);
        const shade = async (png) => { const { channels } = await sharp(png).removeAlpha().stats(); return channels.slice(0, 3).map((c) => Math.round(c.mean)); };
        const right = ([r, g, b]) => look === 'dusk' ? Math.max(r, g, b) < 70 : r > 230 && r < 254 && r - b > 5;
        const firstShade = await shade(first);
        if (!right(firstShade)) problems.push(`the first frame was rgb(${firstShade}), not ${look}`);
        const attribute = await page.locator('html').getAttribute('data-look');
        if (attribute !== look) problems.push('the first frame was marked ' + attribute);
        const bar = await page.locator('meta[name="theme-color"]').getAttribute('content');
        if (bar !== BAR[look]) problems.push('the bar colour started as ' + bar);
        release();
        await page.locator('#root > *').first().waitFor({ state: 'visible' });
        await page.waitForTimeout(800);
        await cdp?.send('Page.stopScreencast');
        await looks(page, look);
        // Later frames carry the photo and cards, so only a jump to the other look counts as a flash.
        let seen = 0;
        for (const [i, frame] of frames.entries()) {
          const [r, g, b] = await shade(frame);
          if (r > 225 && g < 30 && b > 225) continue; // The old page.
          seen += 1;
          const light = (r + g + b) / 3;
          if (look === 'dusk' ? light > 140 : light < 110) problems.push(`frame ${i + 1} of ${frames.length} flashed to rgb(${[r, g, b]})`);
        }
        if (cdp && !seen) problems.push('no frames were recorded');
      } finally { await ctx.close(); }
    });
  }
}
await browser.close();
await report('auto-' + engine, rows);
