// OFFLINE-1: what the random proof doesn't reach, in a real browser: the connection really off, the phone really full
// (the browser's own limit), sending by itself, and removing a member's data with a second tab open.
//   node scripts/offline/check.mjs     (CHROMIUM_PATH: a browser of your own)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const got = [];
const vite = await createServer({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  configFile: false,
  logLevel: 'error',
  cacheDir: join(tmpdir(), 'wmt-offline-check-vite'),
  define: { 'import.meta.env.VITE_OFFLINE': '"true"', 'import.meta.env.VITE_SUPABASE_URL': 'location.origin', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"public"' },
  optimizeDeps: { include: ['@supabase/supabase-js', '@tanstack/react-query'], entries: [] },
  server: { port: 0, host: '127.0.0.1', hmr: false, watch: null },
  plugins: [{
    name: 'check-server',
    configureServer: (server) => void server.middlewares.use(async (req, res, next) => {
      if (req.url.startsWith('/rest/v1/rpc/')) {
        let raw = '';
        for await (const part of req) raw += part;
        got.push(JSON.parse(raw));
        res.setHeader('Content-Type', 'application/json');
        return res.end('{}');
      }
      if (req.url === '/check') {
        res.setHeader('Content-Type', 'text/html');
        return res.end(`<!doctype html><script type="module">
          import { openOffline } from '/src/lib/offline/index.ts';
          localStorage.setItem('wmt-auth', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() / 1000 + 1e6, user: { id: 'amina' } }));
          window.day = new Date().toISOString().slice(0, 10);
          window.phone = await openOffline('amina');
          document.title = 'ready';</script>`);
      }
      return next();
    }),
  }],
});
await vite.listen();
const url = `http://127.0.0.1:${vite.httpServer.address().port}/check`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const until = async (what, test) => {
  for (let i = 0; i < 200; i += 1) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`never happened: ${what}`);
};
async function phone() {
  got.length = 0;
  const context = await browser.newContext();
  const tab = async () => {
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => document.title === 'ready');
    return page;
  };
  return { context, tab };
}
const tick = (page, taskId) => page.evaluate((id) => window.phone.store.addTick('s', { taskId: id, day: window.day, done: true }).then((a) => a.kept), taskId);
const waiting = (page) => page.evaluate(() => window.phone.store.waiting().then((w) => w.length));

{
  const { context, tab } = await phone();
  const [one, two] = [await tab(), await tab()];
  for (const page of [one, two]) await page.evaluate(() => void window.phone.sender.start());
  await context.setOffline(true);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(await tick(one, id), { on: 'phone' });
  assert.equal((await one.evaluate(() => window.phone.sender.flush())).stopped, 'offline');
  await until('the other tab sees them', async () => (await waiting(two)) === 3);
  assert.equal(got.length, 0);
  await context.setOffline(false);
  await until('both tabs hear the connection is back, and send', async () => (await waiting(one)) === 0);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(got.map((g) => g.p_task), ['a', 'b', 'c']);
  console.log('ok  connection off: kept, seen in the other tab, sent by itself when it is back, in order, once each with two tabs open');
  await context.close();
}
{
  const { context, tab } = await phone();
  const page = await tab();
  const cdp = await context.newCDPSession(page);
  const { usage } = await cdp.send('Storage.getUsageAndQuota', { origin: new URL(url).origin });
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: Math.ceil(usage) + 3_000_000 });
  const copies = await page.evaluate(async () => {
    let n = 0;
    while (n < 200 && (await window.phone.store.saveCopy('s', `copy${n}`, crypto.getRandomValues(new Uint8Array(60_000)), 1))) n += 1;
    return n;
  });
  assert.ok(copies > 0 && copies < 200, `the limit was reached (${copies} copies)`);
  for (let i = 0; i < 50; i += 1) assert.deepEqual(await tick(page, `t${i}`), { on: 'phone' });
  assert.equal(await waiting(page), 50);
  await page.close();
  const again = await tab();
  assert.equal(await waiting(again), 50);
  assert.equal((await again.evaluate(() => window.phone.sender.flush())).waiting, 0);
  assert.equal(got.length, 50);
  console.log(`ok  phone really full (after ${copies} saved copies): 50 more ticks were kept, survived a restart and were sent`);
  await context.close();
}
{
  const { context, tab } = await phone();
  const [one, two] = [await tab(), await tab()];
  await context.setOffline(true);
  await tick(one, 'a');
  await two.evaluate(() => window.phone.store.subscribe((e) => { if (e.type === 'cleared') document.title = 'cleared'; }));
  await one.evaluate(() => window.phone.store.clear());
  await until('the other tab is told', async () => (await two.title()) === 'cleared');
  await until('the database is gone', () => two.evaluate(async () => !(await indexedDB.databases()).some((d) => d.name.startsWith('wmt-offline'))));
  await context.setOffline(false);
  const again = await tab();
  assert.equal(await waiting(again), 0);
  assert.equal(got.length, 0);
  console.log('ok  member’s data removed with a second tab open: it is gone, and nothing is sent');
  await context.close();
}
await browser.close();
await vite.close();
