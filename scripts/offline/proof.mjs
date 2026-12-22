// OFFLINE-1, proof: 10,000 random operations and 100 cut-offs at random points, in a real browser.
//   node scripts/offline/proof.mjs [operations] [cut-offs] [seed]     (CHROMIUM_PATH: a browser of your own)
// Several phones run side by side, each with two members who share the phone and the same Spaces. Sample data, on this
// machine only. The server below follows set_task_done and save_journal_entry as they are on the db-functions branch,
// and loses requests, loses answers and fails at random. A cut-off closes the page, crashes it, or kills the browser.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const [OPS, CUTS, SEED] = [Number(process.argv[2] ?? 10_000), Number(process.argv[3] ?? 100), Number(process.argv[4] ?? Date.now() % 1e6)];
const PHONES = 4;
const root = fileURLToPath(new URL('../..', import.meta.url));

let state = SEED;
const chance = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(chance() * list.length)];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const problems = [];
const problem = (text) => problems.push(text);
const ops = new Map(); // op -> what the member did, in order
const opOfId = new Map(); // a tick's id -> op
const receipts = new Map(); // id (tick) or op (entry) -> how each arrival ended
const latest = new Map(); // member -> their last arrival: only that one can be on its way at a cut-off
const sessions = new Map(); // phone and session -> what was wrong with it and how it ended, to explain a problem
const repeats = {}; // why a change arrived more than once -> how often
const made = {}; // phone -> operations so far
const cuts = {}; // phone -> cut-offs so far
const count = { cuts: 0, closed: 0, crashed: 0, killed: 0, requests: 0, lostRequests: 0, lostAnswers: 0, failures: 0, refusalsForgotten: 0, inMemory: 0, inLocalStorage: 0 };
let healthy = false;

// The server ------------------------------------------------------------------------------------------------------------
const days = new Map(); // task and day -> { done, at, mutation }
const entries = new Map(); // member, Space and day -> text
const applied = new Map(); // id -> times it changed anything

function handle(member, fn, body) {
  const bump = (id) => applied.set(id, (applied.get(id) ?? 0) + 1);
  if (fn === 'set_task_done') {
    if (!body.p_task.startsWith(`${member}|`)) {
      problem(`a tick of ${body.p_task} was sent as ${member}`);
      return [403, { message: 'not_allowed' }];
    }
    if (body.p_task.endsWith('|locked')) return [400, { code: 'P0001', message: 'day_locked' }];
    const key = `${body.p_task}|${body.p_day}`;
    const at = Math.min(Date.parse(body.p_ticked_at), Date.now());
    const row = days.get(key);
    if (row?.mutation !== body.p_mutation && (!row || row.at <= at)) {
      days.set(key, { done: body.p_done, at, mutation: body.p_mutation });
      bump(body.p_mutation);
    }
    return [200, { day: body.p_day }];
  }
  const { space_id, day, reflection } = body.p;
  if (!reflection.startsWith(`${member}#`)) problem(`an entry of ${reflection} was sent as ${member}`);
  entries.set(`${member}|${space_id}|${day}`, reflection);
  return [200, 1];
}

async function serve(req, res) {
  let raw = '';
  for await (const part of req) raw += part;
  const body = JSON.parse(raw || '{}');
  if (req.url === '/note') {
    if (body.wrong) problem(`${body.member}: ${body.wrong}`);
    else if (body.step === 'begun') made[body.member.split('m')[0]] += ops.set(body.op, { ...body, n: ops.size, session: cuts[body.member.split('m')[0]] }) ? 1 : 0;
    else if (body.step === 'named') { opOfId.set(body.id, body.op); ops.get(body.op).id = body.id; }
    else Object.assign(ops.get(body.op), { step: 'kept', on: body.on, old: body.old });
    return res.end();
  }
  count.requests += 1;
  await pause(chance() * 3);
  const member = (req.headers.authorization ?? '').replace(/^Bearer token\.|~.*$/g, '');
  const session = Number((req.headers.authorization ?? '').split('~')[1]);
  const fn = req.url.split('/').pop();
  const id = fn === 'set_task_done' ? body.p_mutation : body.p.reflection;
  const luck = healthy ? 1 : chance();
  if (luck < 0.03) { count.lostRequests += 1; return req.socket.destroy(); }
  if (luck < 0.05) { count.failures += 1; res.statusCode = 500; return res.end(JSON.stringify({ code: 'XX000', message: 'something broke' })); }
  if (luck < 0.06) { count.failures += 1; res.statusCode = 503; return res.end('busy'); }
  const before = receipts.get(id) ?? [];
  const last = before.at(-1);
  const lost = luck < 0.09;
  if (last) {
    // The browser forgot that localStorage was emptied, and with the database blocked nothing here can know better.
    const now = sessions.get(`${member.split('m')[0]}/${session}`) ?? '';
    const forgot = last.killed && /blocked|nothing works/.test(now) ? 'killed, and the database is blocked now' : null;
    // It went from localStorage while the database, which had it too, was blocked, and the note of the answer fitted nowhere.
    const noRoom = /nothing works/.test(sessions.get(`${member.split('m')[0]}/${last.session}`) ?? '') && last.session !== session ? 'the answer could not be written down anywhere' : null;
    const why = last.lost ? 'the answer was lost' : (last.excuse ?? forgot ?? noRoom);
    if (why) repeats[why] = (repeats[why] ?? 0) + 1;
    else problem(`${id} was sent again though its answer had arrived in session ${last.session} (${sessions.get(`${member.split('m')[0]}/${last.session}`)}), now ${session} (${now}); op ${last.op}: ${JSON.stringify(ops.get(last.op))}`);
  }
  const op = opOfId.get(id) ?? (fn === 'set_task_done' ? body.p_task.split('|')[1] : id);
  const receipt = { lost, op, session, excuse: null };
  receipts.set(id, [...before, receipt]);
  latest.set(member, receipt);
  const [status, answer] = handle(member, fn, body);
  if (lost) { count.lostAnswers += 1; return req.socket.destroy(); }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  return res.end(JSON.stringify(answer));
}

const vite = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  cacheDir: join(tmpdir(), 'wmt-offline-proof-vite'),
  define: { 'import.meta.env.VITE_SUPABASE_URL': 'location.origin', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"public"' },
  optimizeDeps: { include: ['@supabase/supabase-js', '@tanstack/react-query'], entries: [] },
  server: { port: 0, host: '127.0.0.1', hmr: false, watch: null },
  plugins: [{
    name: 'proof-server',
    configureServer: (server) => void server.middlewares.use((req, res, next) => {
      if (req.url === '/note' || req.url.startsWith('/rest/v1/rpc/')) return void serve(req, res);
      if (req.url === '/proof') {
        res.setHeader('Content-Type', 'text/html');
        return void res.end('<!doctype html><script type="module" src="/scripts/offline/page.ts"></script>');
      }
      return next();
    }),
  }],
});
await vite.listen();
const url = `http://127.0.0.1:${vite.httpServer.address().port}/proof`;

// The phones -------------------------------------------------------------------------------------------------------------
const today = Date.now();
const someDays = [0, 1, 2, 3].map((n) => new Date(today - n * 864e5).toISOString().slice(0, 10));

async function phone(name) {
  const dir = mkdtempSync(join(tmpdir(), 'wmt-phone-'));
  cuts[name] = 0;
  made[name] = 0;
  let browser = null;
  let launched = 0; // the session this browser was started in
  const open = async () => void (browser ??= await chromium.launchPersistentContext(dir, { executablePath: process.env.CHROMIUM_PATH || undefined }));
  const tabAt = async () => {
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => document.title === 'ready');
    return page;
  };
  while (count.cuts < CUTS || ops.size < OPS) {
    const member = `${name}m${pick([1, 1, 2])}`;
    const faults = pick([...Array(12).fill('none'), 'full', 'full', 'blocked', 'nothing works']);
    if (!browser) launched = cuts[name];
    await open();
    sessions.set(`${name}/${cuts[name]}`, `${member}, ${faults}, still open`);
    const tabs = await Promise.all(Array.from({ length: pick([1, 2, 2]) }, tabAt));
    const what = { member, session: cuts[name], ops: 150, faults, spaces: ['s1', 's2'], days: someDays };
    const first = tabs[0].evaluate((r) => window.proof.before(r), { ...what, seed: Math.floor(chance() * 1e9) });
    const work = tabs.map((page, tab) =>
      first.then(() => page.evaluate((r) => window.proof.run(r), { ...what, tab, seed: Math.floor(chance() * 1e9) }))
        .catch((error) => { if (!/closed|crashed|destroyed/i.test(error.message)) problem(`page: ${error.message}`); }));
    // Anywhere: while the old queue is moved, half way through a write, while something is being sent.
    const until = made[name] + Math.floor(chance() * chance() * (OPS / CUTS) * 4);
    let ready = false;
    void Promise.all(work).then(() => { ready = true; });
    while (!ready && made[name] < until) await pause(1);
    await pause(chance() * 30);
    const how = pick(['closed', 'crashed', 'killed']);
    count.cuts += 1;
    count[how] += 1;
    sessions.set(`${name}/${cuts[name]}`, `${member}, ${tabs.length} tabs, ${faults}, ${how}`);
    if (how === 'closed') await Promise.all(tabs.map((t) => t.close()));
    if (how === 'crashed') {
      await Promise.all(tabs.map(async (t) => {
        const cdp = await browser.newCDPSession(t);
        const gone = t.waitForEvent('crash');
        void cdp.send('Page.crash').catch(() => undefined);
        await gone;
        await t.close();
      }));
    }
    if (how === 'killed') {
      // Chromium writes localStorage to the disk a few seconds late, so what only that held since this browser started may
      // be gone with it. That is the browser's doing, today as well: such a change may arrive or not.
      const gone = new Promise((r) => browser.once('close', r));
      execFileSync('pkill', ['-9', '-f', '--', `--user-data-dir=${dir}`]);
      await gone;
      browser = null;
      for (const o of ops.values()) if (o.member.startsWith(`${name}m`) && o.session >= launched && o.old) o.maybe = true;
    }
    for (const o of ops.values()) if (o.member.startsWith(`${name}m`) && o.session === cuts[name] && o.on === 'memory') o.maybe = true;
    await Promise.all(work);
    // The server may still be working on a request that was already on its way.
    await pause(40);
    const last = latest.get(member);
    if (last?.session === cuts[name]) last.excuse = 'cut off before the answer was noted';
    for (const list of receipts.values()) for (const x of list) {
      if (x.session < launched || x.excuse || !x.op.startsWith(`${name}m`)) continue;
      // With the database blocked there was nowhere else to send it from, or to note the answer.
      const blocked = /blocked|nothing works/.test(sessions.get(`${name}/${x.session}`) ?? '');
      if (how === 'killed' && (blocked || ops.get(x.op)?.old || ops.get(x.op)?.on === 'memory')) x.excuse = 'the browser was killed before localStorage reached the disk';
      if (how === 'killed') x.killed = true;
    }
    cuts[name] += 1;
  }
  await open();
  return { name, tabAt, end: async () => { await browser?.close(); rmSync(dir, { recursive: true, force: true }); } };
}

const began = Date.now();
const phones = await Promise.all(Array.from({ length: PHONES }, (_, i) => phone(`p${i + 1}`)));
const middle = Date.now();
healthy = true;
const refused = new Set();
const replaced = new Set(); // entries of the old version that came after a newer one for that day: kept, and shown to the member
let wrongMemberRefused = true;
await Promise.all(phones.map(async (p) => {
  for (const m of [1, 2]) {
    const page = await p.tabAt();
    const left = await page.evaluate(([x, n]) => window.proof.finish(x, n), [`${p.name}m${m}`, cuts[p.name]]);
    if (left.waiting) problem(`${p.name}m${m}: ${left.waiting} still waiting at the end`);
    if (left.old) problem(`${p.name}m${m}: something is still in localStorage`);
    left.refused.forEach((id) => refused.add(id));
    left.replaced.forEach((op) => replaced.add(op));
    await page.close();
  }
  const page = await p.tabAt();
  if (!(await page.evaluate(([a, b]) => window.proof.wrongMember(a, b), [`${p.name}m1`, `${p.name}m2`]))) wrongMemberRefused = false;
  await p.end();
}));
await vite.close();
if (!wrongMemberRefused) problem('sent while another member was signed in');

// What must be true --------------------------------------------------------------------------------------------------------

const story = (list) => list.map((o) => {
  const got = [...(receipts.get(o.id) ?? []), ...(receipts.get(o.op) ?? [])].map((x) => `${x.session} [${sessions.get(`${o.member.split('m')[0]}/${x.session}`) ?? 'the end'}]${x.lost ? ' (answer lost)' : ''}${x.excuse ? ' (cut)' : ''}`);
  return `\n      ${o.op}${replaced.has(o.op) ? ' (shown as replaced)' : ''} ${o.step} ${o.on ?? ''}${o.old ? ' localStorage' : ''}${o.maybe ? ' maybe' : ''}, session ${o.session} [${sessions.get(`${o.member.split('m')[0]}/${o.session}`)}], arrived in ${got.join(', ') || '-'}`;
}).join('');
const bySlot = new Map();
for (const op of ops.values()) bySlot.set(op.slot, [...(bySlot.get(op.slot) ?? []), op]);
let certain = 0;
for (const [slot, list] of bySlot) {
  const sure = (o) => o.step === 'kept' && o.on === 'phone' && !o.maybe;
  for (const o of list) {
    if (o.on === 'memory') count.inMemory += 1;
    if (o.old) count.inLocalStorage += 1;
    if (sure(o)) certain += 1;
    // A tick made by an old version is known by its action, which only it has.
    if (o.kind === 'tick' && sure(o) && o.id) {
      if (!receipts.has(o.id)) problem(`lost: ${o.op}${story(list)}`);
      // Shown from localStorage where the database was full, and that is what a killed browser forgets. Where nothing can be
      // written it was shown from memory, and goes with the page. Counted, not hidden: refusalsForgotten.
      const forgot = (receipts.get(o.id) ?? []).some((x) => /full, killed|nothing works|blocked, killed/.test(sessions.get(`${o.member.split('m')[0]}/${x.session}`) ?? ''));
      if (slot.includes('|locked|') && !refused.has(o.id) && forgot) count.refusalsForgotten += 1;
      else if (slot.includes('|locked|') && !refused.has(o.id)) problem(`refused, but the member can't see it: ${o.op}${story(list)}`);
    }
  }
  if (slot.includes('|locked|')) continue;
  let lastSure = list.filter(sure).at(-1);
  // The old version's last words for a day the member had closed again: kept and shown, not sent. Then the last of ours counts.
  if (lastSure?.op.includes('-old') && list.some((o) => o.n >= lastSure.n && replaced.has(o.op))) lastSure = list.filter((o) => sure(o) && !o.op.includes('-old')).at(-1);
  if (!lastSure) continue;
  const can = list.filter((o) => o.n >= lastSure.n).map((o) => o.value);
  const has = lastSure.kind === 'tick' ? days.get(slot)?.done : entries.get(slot);
  if (!can.includes(has)) problem(`the server has ${has} for ${slot}, not ${can.join(' or ')}${story(list)}`);
}
for (const [id, times] of applied) if (times > 1) problem(`${id} counted ${times} times`);

console.log(JSON.stringify({ seed: SEED, operations: ops.size, 'kept for certain': certain, ...count, 'things ticked or closed': bySlot.size, 'refused and shown': refused.size, 'of those, an undated entry for a day already closed': replaced.size, 'sent again under the same id, because': repeats, seconds: [Math.round((middle - began) / 1000), Math.round((Date.now() - middle) / 1000)] }, null, 1));
console.log(problems.length ? `${problems.length} PROBLEMS\n${problems.slice(0, 12).join('\n')}` : 'Nothing lost, nothing counted twice, nothing sent again after its answer arrived, no member saw or sent another’s.');
process.exit(problems.length ? 1 : 0);
