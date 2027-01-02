/**
 * TH-01 states: the shared parts of the local browser checks (see README.md here).
 * Loopback only. The screens are real; what they talk to is not:
 *  - Supabase, the files Worker and the Qur'an reader are addresses nothing listens on, answered in the browser (`api`).
 *  - the microphone is a tone at one steady level, and a playing sound stands still at 12 seconds,
 *    so the same state draws the same pixels every time.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as playwright from '@playwright/test';
import sharp from 'sharp';

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const loopback = (value) => {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Loopback servers only: ' + url.origin);
  return url.origin;
};
/** main, this branch with the looks on, and this branch with them off. */
export const origins = {
  main: loopback(process.env.LOOKS_BASELINE_URL ?? 'http://127.0.0.1:5174'),
  on: loopback(process.env.LOOKS_CANDIDATE_URL ?? 'http://127.0.0.1:5173'),
  off: loopback(process.env.LOOKS_PLAIN_URL ?? 'http://127.0.0.1:5175'),
};
/** Start the three servers with these as VITE_SUPABASE_URL, VITE_FILES_URL and VITE_QURAN_READER_URL. */
export const stub = { supabase: 'http://127.0.0.1:5199', files: 'http://127.0.0.1:5198', reader: 'http://127.0.0.1:5197' };
export const FIXED = new Date('2026-12-16T09:30:00Z');
export const SIZES = { 390: [390, 844], 820: [820, 1180], 1440: [1440, 900] };
const only = process.env.LOOKS_WIDTHS?.split(',').map(Number);
export const widths = (list = [390, 820, 1440]) => list.filter((w) => !only || only.includes(w));
export const output = path.resolve(process.env.LOOKS_OUTPUT ?? 'test-results/looks-states');
export const save = async (name, png) => { await mkdir(output, { recursive: true }); await writeFile(path.join(output, name + '.png'), png); };

export function launch(engine = 'chromium', extra = []) {
  return playwright[engine].launch(engine === 'chromium' ? {
    executablePath: process.env.LOOKS_CHROMIUM || undefined,
    // One raster thread and whole paints, as in check.mjs: parallel paints can differ by a shade at rounded edges.
    args: ['--no-sandbox', '--disable-gpu', '--disable-lcd-text', '--num-raster-threads=1', '--disable-partial-raster', ...extra],
  } : {});
}

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** A made-up sign-in for the stubbed addresses only: not signed, so no real service would take it. */
const stubSession = JSON.stringify({
  access_token: [b64({ alg: 'none', typ: 'JWT' }), b64({ sub: 'me', role: 'authenticated', exp: 4102444800 }), 'stub'].join('.'),
  refresh_token: 'stub', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800,
  user: { id: 'me', aud: 'authenticated', role: 'authenticated', email: 'member@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-03-02T09:00:00Z' },
});

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };

/**
 * One page in one look. `api` answers the stubbed addresses: { 'rpc/name' | '/v1/path': value | 'fail' | 'offline' | 'hang' };
 * any other table is empty and any other function fails, as in a preview with no Supabase. `session` is a real synthetic one (signed-in runs); then nothing is stubbed.
 * `signedOut` opens with nobody signed in.
 */
export async function open(browser, {
  origin, pathname, look, width = 390, size = SIZES[width], api = {}, session = null, signedOut = false, reducedMotion = 'reduce', clock = 'fixed',
  now = FIXED, context = {}, init, sky, wait = true, prayers = true,
}) {
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, locale: 'en-GB', timezoneId: 'Africa/Lagos',
    reducedMotion, serviceWorkers: 'block', hasTouch: width !== 1440, ...context,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const allowed = new Set([...Object.values(origins), ...(session ? [loopback(process.env.LOOKS_LOCAL_SUPABASE_URL)] : [])]);
  await ctx.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (allowed.has(url.origin) || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    // Steady prayer times (Lagos, 16 Dec). Refused, "Prayer times couldn't load" turned up after a few tries and moved the
    // page while it was being measured; and the arc was never checked with its prayers.
    if (url.hostname === 'api.aladhan.com' && prayers) {
      return route.fulfill({ status: 200, headers: CORS, json: { data: { timings: { Fajr: '05:34', Dhuhr: '12:42', Asr: '16:03', Maghrib: '18:34', Isha: '19:46' }, meta: { timezone: 'Africa/Lagos' } } } });
    }
    if (!Object.values(stub).includes(url.origin)) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const key = Object.keys(api).find((name) => url.pathname.includes(name));
    const answer = key !== undefined ? api[key] : url.pathname.includes('/rpc/') ? 'fail' : [];
    if (answer === 'hang') return undefined;
    if (answer === 'offline') return route.abort('internetdisconnected');
    if (answer === 'fail') return route.fulfill({ status: 500, headers: CORS, json: { message: 'sample failure' } });
    return route.fulfill({ status: 200, headers: CORS, json: answer });
  });
  if (clock === 'fixed') await page.clock.setFixedTime(now);
  else if (clock === 'run') await page.clock.install({ time: now });
  await page.addInitScript(({ theme, auth }) => {
    if (theme !== null) localStorage.setItem('wmt.look', theme);
    localStorage.setItem('wmt.remember_until', String(Date.now() + 86_400_000));
    if (auth) localStorage.setItem('wmt-auth', auth);
    // The microphone: a tone, at one steady level.
    const tone = async () => {
      const audio = new AudioContext();
      const source = audio.createOscillator();
      const out = audio.createMediaStreamDestination();
      source.connect(out); source.start();
      return out.stream;
    };
    // On the prototype: Safari's engine hands out a new `mediaDevices` object now and then, and what was set on the old one is gone.
    if (navigator.mediaDevices) MediaDevices.prototype.getUserMedia = tone;
    else Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: tone } });
    AnalyserNode.prototype.getByteTimeDomainData = function (array) {
      const level = 18;
      for (let i = 0; i < array.length; i += 1) array[i] = 128 + (i % 2 ? level : -level);
    };
    // A sound that plays, and stays at 12 seconds.
    const media = HTMLMediaElement.prototype;
    const at = new WeakMap();
    Object.defineProperty(media, 'currentTime', { configurable: true, get() { return at.get(this) ?? 0; }, set(value) { at.set(this, value); } });
    media.play = function () {
      if (!this.src || window.__soundFails) { this.dispatchEvent(new Event('error')); return Promise.reject(new DOMException('No sound', 'NotSupportedError')); }
      at.set(this, 12);
      this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('timeupdate'));
      return Promise.resolve();
    };
    media.pause = function () { this.dispatchEvent(new Event('pause')); };
  }, { theme: look, auth: signedOut ? null : session ?? stubSession });
  if (init) await page.addInitScript(init);
  await page.goto(origin + pathname, { waitUntil: wait ? 'networkidle' : 'commit' });
  if (wait) {
    await page.locator('#root > *').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    // Every picture on the page loaded and decoded, as the fonts are. A certificate's picture was sometimes taken while
    // its frame was still empty (Safari part 2, certificate-long, #770 and #788). At most 5 seconds; a broken one counts.
    // A lazy one still below the screen may never load, so it isn't waited for.
    await page.evaluate(() => Promise.race([
      Promise.all([...document.images].filter((img) => img.complete || img.loading !== 'lazy' || img.getBoundingClientRect().top < innerHeight).map((img) => (img.complete
        ? img.decode().catch(() => undefined)
        : new Promise((done) => { img.addEventListener('load', () => img.decode().catch(() => undefined).then(done), { once: true }); img.addEventListener('error', done, { once: true }); })))),
      new Promise((done) => setTimeout(done, 5000)),
    ]));
  }
  // A preview lives at another address than its screen, so give it the sky that screen's own address has.
  if (sky && origin === origins.on) await page.evaluate((name) => { document.documentElement.dataset.lookSky = name; }, sky);
  return { ctx, page, errors };
}

/** The same address on the three servers, where a screen prints it (certificates). */
const sameHost = (page) => page.evaluate(() => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.data.includes(location.host)) node.data = node.data.replaceAll(location.host, '127.0.0.1:5173');
  }
});

/** To the top, until the page stays there: a row that opens scrolls to itself, and that can come after its data. */
export async function stayAtTop(page) {
  for (let still = 0, i = 0; still < 3 && i < 30; i += 1) {
    still = await page.evaluate(() => { const at = scrollY; window.scrollTo({ top: 0, behavior: 'instant' }); return at === 0; }) ? still + 1 : 0;
    await page.waitForTimeout(80);
  }
}

export async function shoot(page, { fullPage = true } = {}) {
  // A screen that crashes the same way everywhere would otherwise count as identical.
  if (await page.getByText('Unexpected Application Error!').count()) throw new Error('the screen crashed: ' + await page.locator('h3').first().textContent());
  await sameHost(page);
  // A picture's frame can be on the page a moment before the picture is: an empty certificate failed Safari on 22 Dec.
  // One that never comes (blocked here, or still loading after 3 seconds) is photographed as it is.
  await page.evaluate(() => Promise.race([
    Promise.all([...document.images].filter((i) => i.loading !== 'lazy' && i.getClientRects().length).map((i) => i.decode().catch(() => null))),
    new Promise((done) => { setTimeout(done, 3000); }),
  ]));
  // A whole page is taken from the top: opening a row scrolls to it, and the fixed bottom bar is drawn wherever that ended.
  // Until it stays there: the row's own scroll can come after its data.
  if (fullPage) await stayAtTop(page);
  return page.screenshot({ animations: 'disabled', fullPage });
}

/** Things wider than the window: the page itself. */
export const sideways = (page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));

export async function axe(page) {
  if (!await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ content: await readFile(axePath, 'utf8') });
  const result = await page.evaluate(() => window.axe.run({ runOnly: ['color-contrast'] }));
  return result.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary.split('\n')[1]?.trim() ?? ''}`));
}

const channel = (v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const luminance = (rgb) => rgb.reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * channel(v / 255), 0);
function ratio(fg, bg) {
  const alpha = fg[3] / 255;
  const back = luminance(bg);
  const text = luminance(bg.map((v, i) => fg[i] * alpha + v * (1 - alpha)));
  return (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05);
}
/**
 * Text against the pixels really painted behind it. axe leaves photos and see-through cards undecided
 * ("incomplete"); this measures them, the way sample-contrast.mjs does. Disabled controls are exempt, as in WCAG.
 * `shown`, a picture of the same window, also finds big text painted in another colour than the page says it has.
 */
export async function painted(page, shown) {
  const texts = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const colour = canvas.getContext('2d', { willReadFrequently: true });
    // A sheet is drawn in a portal on document.body since SHEET-PORTAL (Sunday), so look for it anywhere, not only in #root.
    const covers = [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter((d) => d.checkVisibility()).pop();
    const walker = document.createTreeWalker(covers ?? document.getElementById('root'), NodeFilter.SHOW_TEXT);
    const out = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const value = node.textContent.trim();
      if (!value || !parent || parent.closest('svg, script, style, option, [hidden], [aria-hidden="true"], :disabled')) continue;
      if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const style = getComputedStyle(parent);
      const range = document.createRange();
      range.selectNodeContents(node);
      const bounds = range.getBoundingClientRect();
      if (bounds.width < 6 || bounds.height < 8) continue;
      // Faded by an ancestor: count that too.
      let opacity = 1;
      for (let el = parent; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
      colour.clearRect(0, 0, 1, 1); colour.fillStyle = style.color; colour.fillRect(0, 0, 1, 1);
      const fg = [...colour.getImageData(0, 0, 1, 1).data];
      fg[3] *= opacity;
      const font = parseFloat(style.fontSize);
      const large = font >= 24 || (Number(style.fontWeight) >= 700 && font >= 18.667);
      // Not under the fixed bottom bar, nor scrolled out of an open sheet.
      const rects = [...range.getClientRects()].filter((r) => {
        if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return false;
        return [[0.5, 0.5], [0.05, 0.1], [0.95, 0.9]].every(([x, y]) => {
          const top = document.elementFromPoint(r.x + r.width * x, r.y + r.height * y);
          return top && (parent.contains(top) || (top.contains(parent) && top.id !== 'root' && (!covers || covers.contains(top))));
        });
      }).map((r) => [r.x, r.y, r.width, r.height]);
      if (rects.length) out.push({ value: value.slice(0, 60), fg, need: large ? 3 : 4.5, rects });
    }
    return out;
  });
  // Put in the page and painted before the picture: WebKit can otherwise still show some of the text.
  const frames = () => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done(null))); }));
  const hide = await page.addStyleTag({ content: 'body * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; }' });
  await frames();
  const image = await page.screenshot({ animations: 'disabled' });
  await hide.evaluate((el) => el.remove());
  await frames();
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const low = [];
  for (const { value, fg, need, rects } of texts) {
    let least = Infinity;
    for (const [x, y, w, h] of rects) for (const dx of [0.15, 0.33, 0.5, 0.66, 0.85]) for (const dy of [0.33, 0.5, 0.66]) {
      const at = (Math.floor(y + h * dy) * info.width + Math.floor(x + w * dx)) * info.channels;
      if (at >= 0 && at + 2 < data.length) least = Math.min(least, ratio(fg, [...data.subarray(at, at + 3)]));
    }
    if (least < need) low.push(`"${value}" ${least.toFixed(2)} of ${need}`);
  }
  return { read: texts.length, low, wrong: shown ? await miscoloured(shown, texts) : [] };
}

/**
 * Big text that isn't painted in its own colour. Safari's engine once drew Today's title in black on the Dusk sky while the
 * page said white, and every other check passed (17 Dec; not seen again in 1,120 loads). Small letters are too thin to tell.
 */
async function miscoloured(picture, texts) {
  const { data, info } = await sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const wrong = [];
  for (const { value, fg, need, rects } of texts) {
    if (need !== 3 || fg[3] < 230) continue;
    let nearest = 0;
    for (const [x, y, w, h] of rects) {
      const pixels = [];
      for (let j = Math.floor(y); j < Math.min(info.height, y + h); j += 1) {
        for (let i = Math.floor(x); i < Math.min(info.width, x + w); i += 1) {
          const at = (j * info.width + i) * info.channels;
          pixels.push(luminance([data[at], data[at + 1], data[at + 2]]));
        }
      }
      // Most of a line's box is what's behind it. How far from that towards the text's own colour does any pixel get?
      const behind = [...pixels].sort((a, b) => a - b)[pixels.length >> 1];
      const own = luminance(fg.slice(0, 3)) - behind;
      if (Math.abs(own) <= 0.15) nearest = 1;
      else for (const p of pixels) nearest = Math.max(nearest, (p - behind) / own);
    }
    if (nearest < 0.4) wrong.push(`"${value}" isn't painted in its own colour`);
  }
  return wrong;
}

/**
 * A check that found little or no text to read hasn't passed. `read` is how many pieces of text it read on the whole
 * screen, `main` how many on main's (left out where main isn't read the same way).
 */
export const blind = (read, main = 0) => (read === 0 || read < main / 2 ? [`could read only ${read} pieces of text${main ? `, main ${main}` : ''}`] : []);

/**
 * Forced colours: the browser recolours text itself, so hiding it to see behind it doesn't work. Instead, the darkest
 * and lightest pixels where each piece of text sits. Thin letters never quite reach their own colour, hence 0.8.
 */
export async function legible(page) {
  const texts = await page.evaluate(() => {
    // An open sheet is on document.body (SHEET-PORTAL): read it, as painted() does.
    const covers = [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter((d) => d.checkVisibility()).pop();
    const walker = document.createTreeWalker(covers ?? document.getElementById('root'), NodeFilter.SHOW_TEXT);
    const out = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const value = node.textContent.trim();
      if (!value || !parent || parent.closest('script, style, option, [aria-hidden="true"], :disabled') || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      // Words only a screen reader says, in a 1px box.
      const box = parent.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1 && getComputedStyle(parent).overflow === 'hidden') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width < 6 || r.height < 8 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) continue;
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!top || !(parent.contains(top) || top.contains(parent))) continue;
      out.push({ value: value.slice(0, 60), need: parseFloat(getComputedStyle(parent).fontSize) >= 24 ? 3 : 4.5, r: [r.x, r.y, r.width, r.height].map(Math.floor) });
    }
    return out;
  });
  const { data, info } = await sharp(await page.screenshot({ animations: 'disabled' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const low = [];
  for (const { value, need, r: [x, y, w, h] } of texts) {
    let dark = 1; let light = 0;
    for (let j = y; j < Math.min(info.height, y + h); j += 1) for (let i = x; i < Math.min(info.width, x + w); i += 1) {
      const at = (j * info.width + i) * info.channels;
      const l = luminance([data[at], data[at + 1], data[at + 2]]);
      dark = Math.min(dark, l); light = Math.max(light, l);
    }
    if ((light + 0.05) / (dark + 0.05) < need * 0.8) low.push(`"${value}"`);
  }
  return { read: texts.length, low };
}

/** Pixels that differ between two captures; 0 means identical. */
export async function diff(a, b) {
  const raw = (png) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [one, two] = await Promise.all([raw(a), raw(b)]);
  if (one.info.width !== two.info.width || one.info.height !== two.info.height) {
    return { changed: Infinity, note: `${one.info.width}x${one.info.height} against ${two.info.width}x${two.info.height}` };
  }
  let changed = 0; let most = 0;
  const box = [one.info.width, one.info.height, -1, -1];
  for (let i = 0; i < one.data.length; i += 4) {
    const delta = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(one.data[i + c] - two.data[i + c])));
    if (!delta) continue;
    changed += 1; most = Math.max(most, delta);
    const x = (i / 4) % one.info.width; const y = Math.floor(i / 4 / one.info.width);
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return changed ? { changed, note: `delta ${most}, box ${box}` } : { changed: 0 };
}

/** Writes results/<name>.json and a Markdown table, prints the failures, and sets the exit code. */
export async function report(name, rows) {
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, name + '.json'), JSON.stringify(rows, null, 2));
  const cell = (value) => String(value).replaceAll('|', '/').replaceAll('\n', ' ').slice(0, 300);
  const table = ['| State | Width | Look | Result |', '| --- | --- | --- | --- |',
    ...rows.map((r) => `| ${cell(r.state)} | ${r.width} | ${r.look} | ${r.problems.length ? '❌ ' + cell(r.problems.join('; ')) : '✅'} |`)].join('\n');
  await writeFile(path.join(output, name + '.md'), table + '\n');
  const bad = rows.filter((r) => r.problems.length);
  for (const r of bad) console.log(`NOT OK ${name} ${r.state} ${r.width} ${r.look}: ${r.problems.join(' ; ').slice(0, 600)}`);
  console.log(`${name}: ${rows.length - bad.length} of ${rows.length} ok`);
  if (bad.length) process.exitCode = 1;
}
