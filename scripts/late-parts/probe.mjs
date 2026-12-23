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

// 3. The case that bites in Safari: the files a part NEEDS don't come. Signed out, in no group, and on Today; made-up answers.
const m = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8')); const named = (n) => Object.keys(m).find((k) => k.endsWith(n));
const filesOf = (roots) => { const seen = new Set(); const go = (k) => { if (!k || seen.has(k)) return; seen.add(k); (m[k].imports ?? []).forEach(go); }; roots.map(named).forEach(go); return new Set([...seen].flatMap((k) => [m[k].file, ...(m[k].css ?? [])]).map((f) => `/${f}`)); };
const shell = filesOf(['index.html', 'src/App.tsx', 'app/AppGate.tsx']), today = new Set([...shell, ...filesOf(['routes/tabs/Today.tsx'])]);
const own = /\/assets\/(Gate|NoActiveSpace|NoSpace|TickSheet)-[\w-]+\.js$/; const replay = JSON.parse(await readFile(new URL('./replay.json', import.meta.url), 'utf8'));
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url'), id = 'b0000000-0000-4000-8000-000000000020', exp = Math.floor(Date.now() / 1000) + 14400;
const session = JSON.stringify({ access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated', aal: 'aal1' })}.made-up`, refresh_token: 'made-up', expires_at: exp, token_type: 'bearer', user: { id, email: 'n20@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
for (const which of ['only what it needs', 'everything late']) for (const screen of ['signed out', 'in no group', 'the tick sheet']) {
  const context = await browser.newContext({ ...phone, serviceWorkers: 'block', timezoneId: 'Africa/Lagos' }); const page = await context.newPage();
  if (screen !== 'signed out') await page.addInitScript((s) => { localStorage.setItem('wmt-auth', s); localStorage.setItem('wmt.look', 'dawn'); }, session);
  await page.route('http://127.0.0.1:54321/**', (route) => { const r = route.request(); if (r.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors }); const key = `${r.method()} ${new URL(r.url()).pathname}`; const known = screen === 'the tick sheet' ? replay[key] : null; return route.fulfill({ status: 200, headers: cors, body: known?.body ?? (r.method() === 'GET' ? '[]' : 'null') }); });
  const first = today; // the route brings Today's own files before the gate says anything
  fault = { mode: 'drop', match: { test: (path) => path.startsWith('/assets/') && !first.has(path) && !(which === 'only what it needs' && own.test(path)) } };
  await page.goto(`${U}/today`); const label = `${screen}, ${which} refused`; const again = page.getByRole('button', { name: 'Try again' });
  const tap = async () => { await page.getByRole('checkbox').first().click({ timeout: 15_000 }); };
  const sheet = page.getByRole('button', { name: /^Yes/ });
  if (screen === 'the tick sheet') { await tap().catch((e) => console.log('   ', e.message.split('\n')[0])); await page.getByText('No connection. Check your internet').waitFor({ timeout: 10_000 }).catch(() => undefined); }
  else await page.getByRole('heading', { name: 'Reconnecting…' }).waitFor({ timeout: 15_000 }).catch(() => undefined);
  const stuck = (await page.locator('#root, [role=dialog]').allInnerTexts()).join(' ').replace(/\s+/g, ' ').slice(-110); const button = await again.count();
  if (process.env.SHOTS) await page.screenshot({ path: `late-${ENGINE}-${label.replace(/\W+/g, '-')}.png` });
  fault = null; await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const right = async (ms) => (screen === 'signed out' ? page.waitForURL(/\/signin/, { timeout: ms }) : screen === 'in no group' ? page.getByText(/not in a group|Join WMT|invite/i).first().waitFor({ timeout: ms }) : sheet.waitFor({ timeout: ms })).then(() => true, () => false);
  const alone = await right(12_500); let tapped = null;
  if (!alone && await again.count()) { await again.first().click(); if (screen === 'the tick sheet' && !(await right(3_000))) await tap().catch(() => undefined); tapped = await right(15_000); }
  say(alone || tapped === true, `${label}: showed "${stuck}"${button ? ' with Try again' : ''}; line back: ${alone ? 'came by itself' : `still stuck after 12s; Try again ${tapped === null ? 'not offered' : tapped ? 'put it right' : 'did NOT help'}`}`);
  await context.close();
}
await browser.close(); server.close(); console.log(bad ? `${bad} to look at` : 'all well'); process.exit(process.env.STRICT && bad ? 1 : 0);
