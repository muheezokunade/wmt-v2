// EVENING (Reviewer, #830 25 Dec 06:11): Goal-Setting Night, 30 December, 8:30pm. About 230 people open the app within half
// an hour, most on a phone. Here: made-up members and guests over EVE_MINUTES real minutes, on a local Supabase only.
//   members: the event page (the calls the app makes, recorded by evening-record.mjs), register if not yet (the registration
//            Worker, with production's limit), sign in by email code if not signed in (the local mail catcher), open Today
//            (the recorded calls), add a January goal (save_goal), and open Today again.
//   guests:  the event page and register; some sign in afterwards, as a guest who wants to join would.
// The jobs that would run between 19:30 and 20:00 UTC (8:30 to 9pm in Lagos) run at their minute, from cron.job's own text.
// Every 5 s the database is asked how many queries are running and how many wait for a lock.
// Prints no key, code, session or address. Per-address results say only "met" or "not met".
import { execFile } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { codeFromEmail } from './mail.mjs';

const run = promisify(execFile);
const { SUPABASE_URL: api, ANON_KEY: anon, REGISTRATION_URL: reg, PREVIEW_URL: origin, DB_URL: db } = process.env;
for (const u of [api, reg, origin, db]) if (!u || !/(127\.0\.0\.1|localhost)/.test(u)) throw new Error('Local stack only');
const MINUTES = Number(process.env.EVE_MINUTES ?? 30);
const GUEST_SIGN_IN = Number(process.env.EVE_GUEST_SIGN_IN ?? 20);
const { members, guests } = JSON.parse(readFileSync('rehearsal/.evening/people.json', 'utf8'));
const calls = JSON.parse(readFileSync('rehearsal/.evening/calls.json', 'utf8'));
const anonHeaders = anon.startsWith('sb_') ? { apikey: anon } : { apikey: anon, Authorization: `Bearer ${anon}` };
const t0 = Date.now();
const at = () => Date.now() - t0;
const clock = (ms = at()) => { const s = Math.round(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const pause = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const scale = MINUTES / 30;

// What the person reads for each refusal (events.ts, signInMessages.ts, goals.ts).
const READS = {
  'register 429': '“Too many tries from this connection. Wait a minute, then try again.”',
  'register 409': '“Registration for this event has closed.”',
  'code wait': '“A code was sent moments ago. You can ask again in N seconds.”',
  'code email-capacity': '“We can’t send sign-in emails right now. Continue with Google, or try again in an hour.”',
  'code rate-limited': '“Too many codes asked for. Continue with Google, or wait a minute and try again.”',
  'verify bad-code': '“That code is wrong or has expired. Check the email, or send a new code.”',
};

const events = [];
const first = {};
function record(p, step, ms, ok, detail = '') {
  events.push({ step, ms, ok, t: at(), shared: p.shared, detail });
  if (!ok && !first[step]) first[step] = { at: clock(), detail };
}
async function timed(fn) { const s = Date.now(); try { const r = await fn(); return [r, Date.now() - s]; } catch (e) { return [{ ok: false, status: 0, error: String(e).slice(0, 80) }, Date.now() - s]; } }

async function replay(p, list, step) {
  const headers = { ...(p.token ? { apikey: anonHeaders.apikey, Authorization: `Bearer ${p.token}` } : anonHeaders), 'Content-Type': 'application/json' };
  const [results, ms] = await timed(() => Promise.all(list.map((c) => fetch(api + c.path.replaceAll('{user}', p.id ?? ''), {
    method: c.method, headers, body: c.method === 'GET' ? undefined : c.body.replaceAll('{user}', p.id ?? ''),
  }).then(async (r) => { await r.arrayBuffer(); return r; }))));
  const bad = Array.isArray(results) ? results.filter((r) => !r.ok) : [results];
  record(p, step, ms, bad.length === 0, bad.length ? `HTTP ${bad.map((b) => b.status).join(',')}` : '');
}

async function signIn(p) {
  const asked = Date.now();
  const [otp, ms] = await timed(() => fetch(`${api}/auth/v1/otp`, { method: 'POST', headers: { ...anonHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: p.email, create_user: true }) }));
  const text = otp.ok ? '' : (await otp.text?.().catch(() => '') ?? '').slice(0, 200);
  const why = otp.ok ? '' : /after \d+ second/.test(text) ? 'code wait' : /email rate limit|over_email_send_rate_limit/i.test(text) ? 'code email-capacity'
    : otp.status === 429 ? 'code rate-limited' : `code HTTP ${otp.status}`;
  record(p, 'ask for a code', ms, otp.ok, why);
  if (!otp.ok) return false;
  const code = await codeFromEmail(p.email, asked, 90_000).catch(() => null);
  record(p, 'code email arrives', Date.now() - asked, Boolean(code), code ? '' : 'no email in 90 s');
  if (!code) return false;
  const [v, vms] = await timed(() => fetch(`${api}/auth/v1/verify`, { method: 'POST', headers: { ...anonHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'email', email: p.email, token: code }) }));
  record(p, 'type the code', vms, v.ok, v.ok ? '' : 'verify bad-code');
  if (!v.ok) return false;
  const s = await v.json();
  p.token = s.access_token; p.id = s.user?.id ?? p.id;
  return true;
}

async function register(p) {
  const [r, ms] = await timed(() => fetch(`${reg}/v1/events/register`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': p.ip },
    body: JSON.stringify({ event: 'goal-setting-night-2027', firstName: 'Test', email: p.email, phone: '+2348100000000', reminder: true, contact: false }) }));
  record(p, 'register for the event', ms, r.ok, r.ok ? '' : `register ${r.status}`);
  if (r.status === 429) { await pause(60_000); const [again, ms2] = await timed(() => fetch(`${reg}/v1/events/register`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': p.ip },
    body: JSON.stringify({ event: 'goal-setting-night-2027', firstName: 'Test', email: p.email, phone: '+2348100000000', reminder: true, contact: false }) }));
    record(p, 'register again after a minute', ms2, again.ok, again.ok ? '' : `register ${again.status}`); }
}

async function addGoal(p, n) {
  const body = { p: { id: '', space_id: p.space, month: '2027-01-01', pillar: 'health', title: `Walk every day ${n}`, why: '', target_value: 30, target_unit: 'days',
    actions: [{ id: '', title: 'Walk 20 minutes', schedule: 'daily', days: null, anchor: 'evening', at_time: '', must: true, amount: 1 }] } };
  const [r, ms] = await timed(() => fetch(`${api}/rest/v1/rpc/save_goal`, { method: 'POST',
    headers: { apikey: anonHeaders.apikey, Authorization: `Bearer ${p.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  const text = r.ok ? '' : (await r.text?.().catch(() => '') ?? '').slice(0, 120);
  record(p, 'add a January goal', ms, r.ok, r.ok ? '' : `HTTP ${r.status} ${text.match(/"message":"([^"]+)"/)?.[1] ?? ''}`);
}

// Arrivals, with 0 as 8:30pm: 40% in the first three minutes (the link in the WhatsApp groups), 20% around minute 10 (the
// break: "add your goal now"), the rest spread over the half hour. Ten people share one address (a shared Wi-Fi).
const people = [...members, ...guests].map((p, i) => ({ ...p, n: i, ip: `203.0.113.${(i % 250) + 1}` }));
for (const p of people) {
  const r = Math.random();
  p.start = (r < 0.4 ? Math.random() * 3 : r < 0.6 ? 10 + Math.random() * 2 : Math.random() * 30) * 60_000 * scale;
  p.token = p.session?.access_token; p.id = p.id ?? p.session?.user?.id;
  delete p.session;
}
for (const p of people.filter((x) => x.kind === 'guest').slice(0, 7).concat(people.filter((x) => x.kind === 'member' && !x.registered).slice(0, 3))) {
  p.ip = '198.51.100.7'; p.shared = true;
}
const space = (await run('psql', [db, '-qAt', '-c', "select id from public.spaces where slug = 'wmt'"])).stdout.trim();

async function person(p) {
  await pause(p.start);
  await replay(p, calls.event, 'open the event page');
  if (!p.registered) await register(p);
  if (p.kind === 'guest') {
    if (p.n - members.length < GUEST_SIGN_IN) { await pause(20_000 * scale); await signIn(p); }
    return;
  }
  if (!p.token && !(await signIn(p))) return;
  p.space = space;
  await replay(p, calls.today, 'open Today');
  await pause(30_000 * scale); // she reads, then plans January
  await addGoal(p, p.n);
  await replay(p, calls.today, 'Today again, after the goal');
  // Then You, whose card reads my_day (the Reviewer asked for its times, before and after SOLO).
  await replay(p, [{ method: 'POST', path: '/rest/v1/rpc/my_day', body: JSON.stringify({ p_space: p.space }) }], 'open You (my_day)');
}

// The jobs of 19:30 to 20:00 UTC, at their minute, from cron.job (the same text pg_cron runs).
const jobs = Object.fromEntries((await run('psql', [db, '-qAt', '-F', '\t', '-c', 'select jobname, command from cron.job'])).stdout.trim().split('\n').map((l) => l.split('\t')));
const plan = [];
for (let m = 0; m < 30; m += 1) {
  plan.push([m, 'wmt-close-due-days']);
  if ([35, 50].includes(30 + m)) plan.push([m, 'wmt-queue-notifications']);
  if ((30 + m) === 40) plan.push([m, 'wmt-renewal-reminders']);
  if ((30 + m) % 10 === 0) plan.push([m, 'wmt-expire-extension-requests']);
}
const jobRuns = [];
async function jobsLoop() {
  for (const [m, name] of plan) {
    await pause(m * 60_000 * scale - at());
    if (!jobs[name]) continue;
    const s = Date.now();
    const r = await run('psql', [db, '-qAt', '-c', jobs[name]]).then(() => 'ok', (e) => String(e.stderr ?? e).slice(0, 80));
    jobRuns.push({ name, minute: m, ms: Date.now() - s, ok: r === 'ok' });
  }
}
const samples = [];
let sampling = true;
async function sampleLoop() {
  while (sampling) {
    const out = await run('psql', [db, '-qAt', '-F', ',', '-c',
      "select count(*) filter (where state = 'active'), count(*) filter (where wait_event_type = 'Lock') from pg_stat_activity where backend_type = 'client backend'"]).catch(() => null);
    if (out) { const [active, waiting] = out.stdout.trim().split(',').map(Number); samples.push({ t: at(), active, waiting }); }
    await pause(5_000);
  }
}

await run('psql', [db, '-qAt', '-c', 'create extension if not exists pg_stat_statements; select pg_stat_statements_reset();']).catch((e) => console.log('pg_stat_statements:', String(e.stderr ?? e).slice(0, 120)));
console.log(`# ${people.length} people (${members.length} members, ${guests.length} guests) over ${MINUTES} minutes. Started ${new Date().toISOString()}`);
const ticker = setInterval(() => console.log(`# ${clock()} Today opened: ${events.filter((e) => e.step === 'open Today' && e.ok).length}; goals: ${events.filter((e) => e.step === 'add a January goal' && e.ok).length}`), 60_000);
const sampler = sampleLoop();
await Promise.all([...people.map(person), jobsLoop()]);
sampling = false; await sampler; clearInterval(ticker);

const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : 0; };
const lines = ['| Step | Went through | Refused | Median | 95th | Slowest | First refusal (mm:ss) | What they read |', '|---|---|---|---|---|---|---|---|'];
for (const step of [...new Set(events.map((e) => e.step))]) {
  const all = events.filter((e) => e.step === step); const bad = all.filter((e) => !e.ok); const ms = all.map((e) => e.ms); const f = first[step];
  lines.push(`| ${step} | ${all.length - bad.length} | ${bad.length} | ${(q(ms, 0.5) / 1000).toFixed(2)} s | ${(q(ms, 0.95) / 1000).toFixed(2)} s | ${(Math.max(...ms) / 1000).toFixed(2)} s | ${f ? f.at : ''} | ${f ? (READS[f.detail] ?? f.detail) : ''} |`);
}
const busiest = samples.reduce((a, s) => (s.active > a.active ? s : a), { active: 0, waiting: 0, t: 0 });
const jobLines = ['| Job | Minute (0 = 8:30pm) | Took |', '|---|---|---|', ...Object.values(jobRuns.reduce((acc, j) => {
  const k = j.name; acc[k] ??= { name: k, mins: [], ms: [] , bad: 0 }; acc[k].mins.push(j.minute); acc[k].ms.push(j.ms); if (!j.ok) acc[k].bad += 1; return acc; }, {}))
  .map((j) => `| ${j.name} | ${j.mins.length > 6 ? 'every minute' : j.mins.join(', ')} | median ${q(j.ms, 0.5)} ms, slowest ${Math.max(...j.ms)} ms${j.bad ? `, ${j.bad} failed` : ''} |`)];
const sharedMet = events.some((e) => e.shared && /429/.test(e.detail));
const summary = [`### The evening of 30 December: ${people.length} people over ${MINUTES} minutes (local stack)`, '', ...lines, '',
  `**The database, every 5 s:** at most ${busiest.active} queries running at once (at ${clock(busiest.t)}), and at most ${Math.max(0, ...samples.map((s) => s.waiting))} waiting for a lock.`, '',
  ...jobLines, '', `**The shared address (10 people):** ${sharedMet ? 'met' : 'not met'} on the registration Worker.`];
console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
writeFileSync('rehearsal/.evening/events.json', JSON.stringify({ events, samples, jobRuns }));
const today = events.filter((e) => e.step === 'open Today');
process.exit(today.filter((e) => e.ok).length >= members.length * 0.9 ? 0 : 1);
