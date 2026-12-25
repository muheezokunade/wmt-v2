// SATURDAY (Reviewer, #830 25 Dec, 03:12): the busy hour after sign-ups open. 120 made-up people over 20 minutes, some at
// the same moment, 10 of them behind one address (a shared Wi-Fi). Each saves her place through the registration Worker
// (run locally with production's limit), asks Auth for a code, reads it from the local mail catcher and types it. A few tap
// "send again" too soon, and a few type a wrong code first, as people do.
// Local stack only: refuses any URL that isn't 127.0.0.1 or localhost. Prints no code, key or address. Per-address results
// say only "met" or "not met" (Reviewer: the rest goes to the Reviewer encrypted).
// Usage: SUPABASE_URL=… ANON_KEY=… REGISTRATION_URL=http://127.0.0.1:8790 ORIGIN=http://127.0.0.1:8788 node rehearsal/busy-hour.mjs
import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

const { SUPABASE_URL: api, ANON_KEY: anon, REGISTRATION_URL: reg, ORIGIN: origin } = process.env;
const MAIL = process.env.MAIL_URL ?? 'http://127.0.0.1:54324';
const MINUTES = Number(process.env.BUSY_MINUTES ?? 20);
const PEOPLE = Number(process.env.BUSY_PEOPLE ?? 120);
for (const u of [api, reg, origin, MAIL]) {
  if (!u || !['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Local stack only: refusing ' + u);
}
if (!anon) throw new Error('ANON_KEY is needed');
const auth = anon.startsWith('sb_') ? { apikey: anon } : { apikey: anon, Authorization: `Bearer ${anon}` };
const t0 = Date.now();
const clock = () => { const s = Math.round((Date.now() - t0) / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// What the app shows for each refusal (JoinSeason.tsx, signInMessages.ts).
const READS = {
  'registration 429': '“Too many attempts. Wait a minute and try again.”',
  'code wait': '“A code was sent moments ago. You can ask again in N seconds.”',
  'code email-capacity': '“We can’t send sign-in emails right now. Continue with Google, or try again in an hour.”',
  'code rate-limited': '“Too many codes asked for. Continue with Google, or wait a minute and try again.”',
  'verify bad-code': '“That code is wrong or has expired. Check the email, or send a new code.”',
  'verify rate-limited': '“Too many codes asked for. Continue with Google, or wait a minute and try again.”',
};

// The people. Addresses are from the documentation ranges (198.51.100.0/24, 203.0.113.0/24): nobody's real address.
const SHARED = '198.51.100.7';
const people = [];
for (let i = 0; i < PEOPLE; i += 1) {
  let at;
  if (i < 25) at = Math.random() * 1_000; // the morning message goes out: 25 open it in the same second
  else if (i < 40) at = 5 * 60_000 + Math.random() * 1_000; // a WhatsApp group shares the link at minute 5
  else at = Math.random() * MINUTES * 60_000;
  people.push({
    i,
    at: at * (MINUTES / 20),
    ip: `203.0.113.${(i % 250) + 1}`,
    email: `qa-busy-${randomBytes(5).toString('hex')}@example.test`,
    resend: i % 7 === 2, // taps "send again" 20 seconds after the first code
    typo: i % 11 === 5, // types one wrong code first
  });
}
// Ten behind the shared Wi-Fi: two in the first rush, the rest through the morning, three of them arriving together.
const shared = [people[3], people[17], ...people.filter((p) => p.i >= 40 && p.i % 8 === 0).slice(0, 8)];
for (const p of shared) p.ip = SHARED;
for (const p of shared.slice(0, 3)) p.at = 8 * 60_000 * (MINUTES / 20) + Math.random() * 500;

const events = [];
const first = {};
function record(p, kind, ok, detail = '') {
  events.push({ t: Date.now() - t0, kind, ok, shared: p.ip === SHARED, detail });
  if (!ok && !first[kind]) { first[kind] = { at: clock(), shared: p.ip === SHARED, detail }; }
}

async function newestCode(email, since) {
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    const r = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).catch(() => null);
    if (r?.ok) {
      const list = ((await r.json()).messages ?? []).sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created));
      if (list[0] && Date.parse(list[0].Created) >= since - 2_000) {
        const m = await (await fetch(`${MAIL}/api/v1/message/${list[0].ID}`)).json();
        const code = /\b(\d{8})\b/.exec(`${m.Text ?? ''} ${m.HTML ?? ''}`)?.[1];
        if (code) return { code, seconds: (Date.now() - since) / 1000 };
      }
    }
    await pause(1_500);
  }
  return null;
}

function codeRefusal(status, text) {
  if (/after \d+ second/.test(text)) return 'code wait';
  if (/over_email_send_rate_limit|email rate limit/i.test(text)) return 'code email-capacity';
  if (status === 429 || /over_/.test(text)) return 'code rate-limited';
  return `code HTTP ${status}`;
}

async function person(p) {
  await pause(p.at);
  // 1. The form on /join/2027 (the registration Worker).
  const saved = await fetch(`${reg}/v1/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': p.ip },
    body: JSON.stringify({ season: '2027', name: 'Test', email: p.email, phone: '+2348100000000', focus: ['Fitness'] }),
  }).catch(() => null);
  record(p, 'registration', saved?.status === 204, saved ? (saved.status === 429 ? 'registration 429' : `registration HTTP ${saved.status}`) : 'no answer');
  if (saved?.status === 429) {
    await pause(60_000); // she waits a minute, as the message says, and tries once more
    const again = await fetch(`${reg}/v1/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': p.ip },
      body: JSON.stringify({ season: '2027', name: 'Test', email: p.email, phone: '+2348100000000', focus: ['Fitness'] }),
    }).catch(() => null);
    record(p, 'registration (after a minute)', again?.status === 204, `registration HTTP ${again?.status}`);
  }
  // 2. "Send me a code".
  const asked = Date.now();
  const otp = await fetch(`${api}/auth/v1/otp`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json', 'X-Forwarded-For': p.ip },
    body: JSON.stringify({ email: p.email, create_user: true }),
  });
  const otpText = (await otp.text()).slice(0, 300);
  record(p, 'code', otp.ok, otp.ok ? '' : codeRefusal(otp.status, otpText));
  if (!otp.ok) return;
  if (p.resend) {
    await pause(20_000);
    const r = await fetch(`${api}/auth/v1/otp`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json', 'X-Forwarded-For': p.ip },
      body: JSON.stringify({ email: p.email, create_user: true }),
    });
    const t = (await r.text()).slice(0, 300);
    record(p, 'send again after 20 s', r.ok, r.ok ? '' : codeRefusal(r.status, t));
  }
  // 3. The email, and typing the code.
  const mail = await newestCode(p.email, asked);
  record(p, 'email arrived', Boolean(mail), mail ? `${mail.seconds.toFixed(1)} s` : 'no email in 90 s');
  if (!mail) return;
  p.emailSeconds = mail.seconds;
  if (p.typo) {
    const wrong = String((Number(mail.code) + 1) % 100_000_000).padStart(8, '0');
    const r = await fetch(`${api}/auth/v1/verify`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json', 'X-Forwarded-For': p.ip },
      body: JSON.stringify({ type: 'email', email: p.email, token: wrong }),
    });
    record(p, 'wrong code first', r.status !== 429, r.status === 429 ? 'verify rate-limited' : `HTTP ${r.status} (expected a refusal)`);
    await pause(5_000);
  }
  const v = await fetch(`${api}/auth/v1/verify`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json', 'X-Forwarded-For': p.ip },
    body: JSON.stringify({ type: 'email', email: p.email, token: mail.code }),
  });
  record(p, 'signed in', v.ok, v.ok ? '' : v.status === 429 ? 'verify rate-limited' : 'verify bad-code');
}

console.log(`# ${PEOPLE} people over ${MINUTES} minutes, ${shared.length} behind one address. Started ${new Date().toISOString()}`);
const ticker = setInterval(() => {
  const done = events.filter((e) => e.kind === 'signed in').length;
  console.log(`# ${clock()} signed in so far: ${done}`);
}, 60_000);
await Promise.all(people.map(person));
clearInterval(ticker);

// The public summary: counts and first refusals, with the shared address shown only as met / not met.
const kinds = [...new Set(events.map((e) => e.kind))];
const lines = ['| Step | Went through | Refused | First refusal (mm:ss) | What she reads |', '|---|---|---|---|---|'];
for (const k of kinds) {
  const all = events.filter((e) => e.kind === k);
  const bad = all.filter((e) => !e.ok);
  const f = first[k];
  const why = f ? (READS[f.detail] ?? f.detail) : '';
  lines.push(`| ${k} | ${all.length - bad.length} | ${bad.length} | ${f ? f.at : ''} | ${why} |`);
}
const secs = people.map((p) => p.emailSeconds).filter(Boolean).sort((a, b) => a - b);
const q = (x) => (secs.length ? secs[Math.min(secs.length - 1, Math.floor(x * secs.length))].toFixed(1) : '-');
const sharedRefused = events.some((e) => e.shared && !e.ok && /429|rate-limited/.test(e.detail));
const emails = events.filter((e) => (e.kind === 'code' || e.kind === 'send again after 20 s') && e.ok).length;
const hosted = JSON.parse(readFileSync(new URL('../supabase/auth.json', import.meta.url), 'utf8'));
const summary = [
  `### The busy hour: ${PEOPLE} people over ${MINUTES} minutes (local stack)`,
  '',
  ...lines,
  '',
  `- Emails asked of Auth: ${emails} (the hourly allowance here: ${process.env.EMAIL_PER_HOUR ?? 'config.toml'}; production after Friday: ${hosted.rate_limit_email_sent}).`,
  `- Time for a code email to reach the local catcher: median ${q(0.5)} s, slowest ${q(0.99)} s (local mail, not Brevo).`,
  `- The shared address (10 people): ${sharedRefused ? 'met' : 'not met'} on the registration Worker. Local Auth doesn't limit by address, so codes and checks per address are by the numbers only.`,
];
console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
for (const k of kinds) {
  const f = first[k];
  if (f) console.log(`::notice title=Busy hour, first refusal::${k} at ${f.at}: ${READS[f.detail] ?? f.detail}`);
}
console.log(`::notice title=Busy hour::${events.filter((e) => e.kind === 'signed in' && e.ok).length} of ${PEOPLE} signed in; emails ${emails}; median email ${q(0.5)} s; shared address ${sharedRefused ? 'met' : 'not met'}`);
const signedIn = events.filter((e) => e.kind === 'signed in' && e.ok).length;
process.exit(signedIn >= PEOPLE * 0.9 ? 0 : 1);
