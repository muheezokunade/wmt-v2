// EVENING (Reviewer, #830 25 Dec 06:11): makes the people for the evening of 30 December on a local Supabase only.
// MEMBERS made-up members (accounts through Auth's admin API, then rehearsal/evening-setup.sql), of whom SIGNED_IN are
// already signed in on their phone (a session made without an email, as e2e/setup-member.mjs does), and GUESTS made-up
// guests with no account. Writes rehearsal/.evening/people.json (gitignored). Prints no key, code or session.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const { SUPABASE_URL: api, SERVICE_KEY: service, ANON_KEY: anon, DB_URL: db } = process.env;
for (const u of [api, db]) if (!u || !/(127\.0\.0\.1|localhost)/.test(u)) throw new Error('Local stack only');
const MEMBERS = Number(process.env.EVE_MEMBERS ?? 150);
const SIGNED_IN = Number(process.env.EVE_SIGNED_IN ?? 100);
const GUESTS = Number(process.env.EVE_GUESTS ?? 80);
const REGISTERED = Number(process.env.EVE_REGISTERED ?? 60);
const key = (k) => (k.startsWith('sb_') ? { apikey: k } : { apikey: k, Authorization: `Bearer ${k}` });
const email = () => `qa-eve-${randomBytes(5).toString('hex')}@example.test`;

async function must(path, { method = 'GET', body, k = service } = {}) {
  const r = await fetch(`${api}${path}`, { method, headers: { ...key(k), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path.split('?')[0]}: HTTP ${r.status}`);
  return r.json();
}

const members = [];
for (let i = 0; i < MEMBERS + 1; i += 1) {
  const e = email();
  const user = await must('/auth/v1/admin/users', { method: 'POST', body: { email: e, email_confirm: true } });
  members.push({ email: e, id: user.id, kind: 'member' });
}
execFileSync('psql', [db, '-q', '-v', `emails=${members.map((m) => m.email).join(',')}`, '-v', `registered=${REGISTERED}`,
  '-f', 'rehearsal/evening-setup.sql'], { stdio: 'inherit' });
for (const [i, m] of members.entries()) {
  m.registered = i < REGISTERED;
  if (i >= MEMBERS - SIGNED_IN && i < MEMBERS) {
    const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: m.email } });
    const hash = link.hashed_token ?? link.properties?.hashed_token;
    m.session = await must('/auth/v1/verify', { method: 'POST', k: anon, body: { type: 'magiclink', token_hash: hash } });
  }
}
// The last member is for the browser walk (evening.spec.ts), not the load; and two guests for the walk after the event.
const walker = members.pop();
const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: walker.email } });
walker.session = await must('/auth/v1/verify', { method: 'POST', k: anon, body: { type: 'magiclink', token_hash: link.hashed_token ?? link.properties?.hashed_token } });
const guests = Array.from({ length: GUESTS }, () => ({ email: email(), kind: 'guest' }));
const walkGuests = [email(), email()];
mkdirSync('rehearsal/.evening', { recursive: true });
writeFileSync('rehearsal/.evening/people.json', JSON.stringify({ members, guests }));
writeFileSync('rehearsal/.evening/walk.json', JSON.stringify({ walker, walkGuests }));
console.log(`${members.length} members (${members.filter((m) => m.session).length} already signed in, ${REGISTERED} already registered), ${guests.length} guests`);
