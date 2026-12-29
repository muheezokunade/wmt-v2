// SEE-THROUGH (Reviewer, #830 29 Dec 20:06): open one thing over a page, in a look, at a width, and measure
//  1. how much of the page comes through it: the page behind is painted black, then white (everything outside the
//     overlay's own elements), with the overlay's words hidden; per pixel, see-through = (white - black) / 255. Every
//     layer the browser paints counts, blur included, because these are the browser's own pixels.
//  2. the contrast of each of its words against what is really behind them: the real page, the overlay's words hidden,
//     sampled under each line; and the worst case, over a black or a white page.
// Made-up data only: the app on 127.0.0.1, its API answered by a local PostgREST, a fake session minted with a made-up secret.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
const require = createRequire('/tmp/cb/package.json');
const { chromium } = require('@playwright/test');
const { PNG } = createRequire('/tmp/st-tools/package.json')('pngjs');

const cfg = JSON.parse(process.argv[2]);   // {name, port, path, look, width, user?, act, overlay, scroll?, now?}
const OUT = process.env.OUT ?? '/tmp/st-out';
fs.mkdirSync(OUT, { recursive: true });
const SECRET = 'local-walk-only-made-up-secret-0123456789abcdef';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64(c); return `${h}.${p}.${crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`; };

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium_headless_shell', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: cfg.width, height: cfg.width < 800 ? 844 : 900 }, timezoneId: 'Africa/Lagos', serviceWorkers: 'block', reducedMotion: 'reduce' });
let session = null;
if (cfg.user) {
  const exp = Math.floor(Date.now() / 1000) + 86400 * 30;
  const access = jwt({ sub: cfg.user.id, role: 'authenticated', aud: 'authenticated', email: cfg.user.email, exp, aal: cfg.user.aal ?? 'aal1', session_id: cfg.user.sid,
    amr: [{ method: cfg.user.aal === 'aal2' ? 'totp' : 'otp', timestamp: Math.floor(Date.now() / 1000) }] });
  const user = { id: cfg.user.id, aud: 'authenticated', role: 'authenticated', email: cfg.user.email, email_confirmed_at: '2026-12-01T09:00:00Z', app_metadata: { provider: 'email' }, user_metadata: {},
    factors: cfg.user.aal === 'aal2' ? [{ id: 'f0000000-0000-4000-8000-000000000001', factor_type: 'totp', status: 'verified', friendly_name: 'Phone' }] : [], created_at: '2026-12-01T08:00:00Z' };
  session = { access_token: access, token_type: 'bearer', expires_in: 2592000, expires_at: exp, refresh_token: 'local-walk', user };
}
await ctx.route('http://127.0.0.1:54399/**', async (r) => {
  const u = new URL(r.request().url());
  if (u.pathname.startsWith('/rest/v1/')) return r.fulfill({ response: await r.fetch({ url: 'http://127.0.0.1:54398' + u.pathname.slice(8) + u.search }) });
  if (u.pathname === '/auth/v1/user' && session) return r.fulfill({ json: session.user });
  if (u.pathname === '/auth/v1/token' && session) return r.fulfill({ json: session });
  return r.fulfill({ status: session ? 200 : 401, json: {} });
});
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(([s, look]) => { if (s) localStorage.setItem('wmt-auth', JSON.stringify(s)); localStorage.setItem('wmt.look', look); }, [session, cfg.look]);
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
if (cfg.now) await page.clock.setFixedTime(new Date(cfg.now));
await page.goto(`http://127.0.0.1:${cfg.port}${cfg.path}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
if (cfg.scroll) await page.evaluate((y) => window.scrollTo(0, y), cfg.scroll);
await page.waitForTimeout(300);
if (cfg.act) await new Function('p', 'return (async()=>{' + cfg.act + '})()')(page);
await page.waitForTimeout(900);
const found = await page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  el.setAttribute('data-ov', ''); el.querySelectorAll('*').forEach((c) => c.setAttribute('data-ov', ''));
  const r = el.getBoundingClientRect();
  return { x: Math.max(0, r.left), y: Math.max(0, r.top), w: Math.min(innerWidth, r.right) - Math.max(0, r.left), h: Math.min(innerHeight, r.bottom) - Math.max(0, r.top) };
}, cfg.overlay);
if (!found) { console.log(JSON.stringify({ name: cfg.name, look: cfg.look, width: cfg.width, error: 'overlay not found: ' + cfg.overlay, errors })); await browser.close(); process.exit(0); }

// Its words: every element with its own text, a button, a link or a field.
const texts = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('[data-ov]')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const field = /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(checkbox|radio|hidden|range|color|file)$/.test(el.type));
    if (!own && !field) continue;
    const st = getComputedStyle(el); if (st.visibility === 'hidden' || st.display === 'none' || +st.opacity === 0) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue;
    const size = parseFloat(st.fontSize), weight = parseInt(st.fontWeight, 10);
    const disabled = el.closest('button:disabled, [aria-disabled="true"], fieldset:disabled') !== null || el.disabled === true;
    out.push({ disabled, text: (field ? (el.value || el.placeholder || el.tagName) : el.textContent).trim().replace(/\s+/g, ' ').slice(0, 40), color: st.color,
      large: size >= 24 || (size >= 18.66 && weight >= 700), box: { x: r.left, y: r.top, w: r.width, h: r.height },
      opacity: [...function* (e) { while (e) { yield +getComputedStyle(e).opacity; e = e.parentElement; } }(el)].reduce((a, b) => a * b, 1) });
  }
  return out;
});
const shot = async (file) => { await page.screenshot({ path: `${OUT}/${file}.png` }); return PNG.sync.read(fs.readFileSync(`${OUT}/${file}.png`)); };
const real = await shot(`${cfg.name}-real`);
const addStyle = (css) => page.evaluate((c) => { const s = document.createElement('style'); s.dataset.st = ''; s.textContent = c; document.head.append(s); }, css);
const clearStyle = () => page.evaluate(() => document.querySelectorAll('style[data-st]').forEach((s) => s.remove()));
const HIDE_WORDS = '[data-ov], [data-ov]::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; } [data-ov] svg, [data-ov] img { visibility: hidden !important; }';
const behind = (c) => `*:not([data-ov]), *:not([data-ov])::before, *:not([data-ov])::after { background: ${c} !important; color: ${c} !important; border-color: ${c} !important; box-shadow: none !important; text-shadow: none !important; outline-color: ${c} !important; fill: ${c} !important; stroke: ${c} !important; }
  html, body { background: ${c} !important; } img:not([data-ov]), video:not([data-ov]), canvas:not([data-ov]), svg:not([data-ov]), picture:not([data-ov]) { visibility: hidden !important; }`;
await addStyle(HIDE_WORDS); await page.waitForTimeout(150);
const realBg = await shot(`${cfg.name}-realbg`);
await addStyle(behind('#000')); await page.waitForTimeout(150);
const black = await shot(`${cfg.name}-black`);
await clearStyle(); await addStyle(HIDE_WORDS); await addStyle(behind('#fff')); await page.waitForTimeout(150);
const white = await shot(`${cfg.name}-white`);
await clearStyle();

const px = (img, x, y) => { const i = (img.width * Math.round(y) + Math.round(x)) << 2; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const sample = (img, b) => {  // the median colour over a box
  const xs = [], step = Math.max(1, Math.floor(Math.min(b.w, b.h) / 6));
  for (let y = Math.max(0, b.y); y < Math.min(img.height - 1, b.y + b.h); y += step) for (let x = Math.max(0, b.x); x < Math.min(img.width - 1, b.x + b.w); x += step) xs.push(px(img, x, y));
  if (!xs.length) return [0, 0, 0];
  return [0, 1, 2].map((k) => xs.map((c) => c[k]).sort((a, b) => a - b)[xs.length >> 1]);
};
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };
const parse = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { c: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 }; };
const over = (fg, a, bg) => fg.map((v, k) => v * a + bg[k] * (1 - a));

// See-through over the overlay's whole box (its own pixels): the share of the page behind that reaches the eye.
let sum = 0, n = 0, max = 0;
for (let y = found.y; y < found.y + found.h; y += 3) for (let x = found.x; x < found.x + found.w; x += 3) {
  const bk = px(black, x, y), wh = px(white, x, y);
  const t = ((wh[0] - bk[0]) + (wh[1] - bk[1]) + (wh[2] - bk[2])) / 765;
  sum += t; n++; if (t > max) max = t;
}
const words = texts.map((t) => {
  const { c, a } = parse(t.color);
  const alpha = a * t.opacity;
  const bgs = { real: sample(realBg, t.box), black: sample(black, t.box), white: sample(white, t.box) };
  const cr = Object.fromEntries(Object.entries(bgs).map(([k, bg]) => [k, +ratio(over(c, alpha, bg), bg).toFixed(2)]));
  const need = t.large ? 3 : 4.5;
  // Text in a disabled control needs no contrast (WCAG 1.4.3); it is listed, not counted.
  return { text: t.text, need, real: cr.real, worst: Math.min(cr.black, cr.white), disabled: t.disabled, fails: !t.disabled && cr.real < need, risky: !t.disabled && Math.min(cr.black, cr.white) < need };
});
const result = { name: cfg.name, look: cfg.look, width: cfg.width, seeThrough: +(sum / Math.max(n, 1)).toFixed(3), seeThroughMax: +max.toFixed(3),
  failing: words.filter((w) => w.fails), disabledLow: words.filter((w) => w.disabled && w.real < w.need).map((w) => w.text), risky: words.filter((w) => !w.fails && w.risky).length, words: words.length,
  minReal: words.length ? Math.min(...words.map((w) => w.real)) : null, errors };
fs.writeFileSync(`${OUT}/${cfg.name}.json`, JSON.stringify({ ...result, all: words }, null, 1));
console.log(JSON.stringify(result));
await browser.close();
