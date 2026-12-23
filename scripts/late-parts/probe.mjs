// A probe, not for main (#27, Reviewer 23 Dec): after an import() fails, does this browser ask the network again?
// The server really drops the connection (or cuts it short, or answers 500 or 404), rather than the browser's own tools refusing
// it, and counts what it's asked for. Usage: node scripts/late-parts/probe.mjs chromium|webkit  (needs dist/, built)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import * as pw from '@playwright/test';

const ENGINE = process.argv[2] ?? 'chromium';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const EXTRA = { '/p/leaf.js': 'export const ok = 1;', '/p/parent.js': "import { ok } from '/p/leaf.js'; export const sum = ok + 1;", '/p/index.html': '<!doctype html><title>probe</title>' };
let fault = null; const hits = {};
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  hits[path] = (hits[path] ?? 0) + 1;
  if (fault && fault.match.test(path)) {
    if (fault.mode === 'drop') return req.socket.destroy();
    if (fault.mode === 'cut') { res.writeHead(200, { 'content-type': 'text/javascript', 'content-length': 90_000 }); res.write('export const a'); return setTimeout(() => req.socket.destroy(), 50); }
    res.writeHead(Number(fault.mode), { 'content-type': 'text/plain' }); return res.end('no');
  }
  let body = EXTRA[path], type = TYPES[extname(path)] ?? 'application/octet-stream';
  if (body === undefined) { try { body = await readFile(join('dist', path === '/' ? 'index.html' : path)); } catch { if (extname(path)) { res.writeHead(404); return res.end(); } body = await readFile('dist/index.html'); type = 'text/html'; } }
  if (path === '/') type = 'text/html';
  res.writeHead(200, { 'content-type': type, 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }); res.end(body);
});
await new Promise((r) => server.listen(5190, '127.0.0.1', r));
const U = 'http://127.0.0.1:5190'; const browser = await pw[ENGINE].launch(); let bad = 0;
const say = (ok, line) => { if (!ok) bad += 1; console.log(`${ok ? 'ok  ' : 'BAD '} ${line}`); };
console.log(ENGINE, browser.version());

// 1. The bare question.
for (const [what, file, broken] of [['the file itself', '/p/leaf.js', /leaf/], ['a file it needs', '/p/parent.js', /leaf/]]) for (const mode of ['drop', 'cut', '500', '404']) {
  const page = await browser.newPage(); await page.goto(`${U}/p/index.html`); for (const k of Object.keys(hits)) delete hits[k];
  const ask = (f) => page.evaluate((u) => import(u).then(() => 'came', (e) => `failed (${e.message.slice(0, 60)})`), f);
  fault = { match: broken, mode }; const first = await ask(file), second = await ask(file); fault = null; const third = await ask(file); const other = await ask(`${file}?again`);
  say(third === 'came', `${what}, ${mode}: 1st ${first}; 2nd ${second.split(' ')[0]}; line back: ${third}; at a new address: ${other.split(' ')[0]}; asked for ${Object.entries(hits).filter(([k]) => k.startsWith('/p/')).map(([k, n]) => `${k} ${n}x`).join(', ')}`);
  await page.close();
}

// 2. The app, as a first visit: signed out, the gate's file won't come, then it does.
const phone = pw.devices['iPhone 13']; delete phone.defaultBrowserType;
for (const serviceWorkers of ['allow', 'block']) for (const mode of ['drop', 'cut', '500']) for (const online of [true, false]) {
  const context = await browser.newContext({ ...phone, serviceWorkers }); const page = await context.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
  for (const k of Object.keys(hits)) delete hits[k];
  fault = { match: /\/assets\/Gate-[\w-]+\.js$/, mode }; await page.goto(`${U}/today`);
  const label = `first visit, ${mode}, service worker ${serviceWorkers === 'allow' ? 'on' : 'off'}, ${online ? 'told the line is back' : 'not told'}`;
  const told = await page.getByRole('heading', { name: 'Reconnecting…' }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
  await page.waitForTimeout(1_000); fault = null; if (online) await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const began = Date.now(); const on = await page.waitForURL(/\/signin/, { timeout: 25_000 }).then(() => true, () => false);
  const wrong = await page.getByText('Something went wrong').count();
  say(told && on && !wrong, `${label}: said Reconnecting ${told}; went on to sign in ${on}${on ? ` after ${((Date.now() - began) / 1000).toFixed(1)}s` : ''}; error page ${wrong}; Gate asked for ${Object.entries(hits).find(([k]) => /\/Gate-[\w-]+\.js$/.test(k))?.[1] ?? 0}x${errors.length ? `; page errors ${JSON.stringify([...new Set(errors)].slice(0, 2))}` : ''}`);
  if (!on) { const before = Date.now(); await page.reload(); say(await page.waitForURL(/\/signin/, { timeout: 15_000 }).then(() => true, () => false), `   and after they open it again themselves (${Date.now() - before}ms)`); }
  await context.close();
}
await browser.close(); server.close(); console.log(bad ? `${bad} to look at` : 'all well'); process.exit(process.env.STRICT && bad ? 1 : 0);
