#!/usr/bin/env node
// F-12 delivery test: "20 codes sent to 20 outside addresses within 10 minutes all arrive".
// Runbook: docs/runbooks/email-delivery-test.md. Run on Muheez's own machine, never in CI.
//
// SENDS REAL EMAILS. Use only addresses whose owners agreed to receive a test code.
// Each address also gets an account on the project it runs against: use STAGING (production refused).
//
//   node scripts/send-test-codes.mjs addresses.txt --dry-run
//       checks the list (20 different addresses) and shows the mix of email providers. Sends nothing.
//   SUPABASE_URL=https://<staging-ref>.supabase.co SUPABASE_ANON_KEY=<staging public key> \
//     node scripts/send-test-codes.mjs addresses.txt
//       sends one code to each, 25 seconds apart (20 take about 8 minutes, inside the 10-minute
//       window and the 100-an-hour limit), and writes inbox-results.csv next to the list to tick.
//   SUPABASE_URL=… SUPABASE_SERVICE_KEY=<staging service key> \
//     node scripts/send-test-codes.mjs addresses.txt --cleanup
//       afterwards: removes the staging accounts the test made for these addresses, only those that
//       never signed in. Muheez pastes the key into his terminal for that one run.
//
// The screen shows each address masked (a•••@gmail.com), so a pasted output names nobody.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const GAP_MS = 25_000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** a•••@gmail.com: the first letter and the domain only. */
export function mask(email) {
  const [user, domain] = email.split('@');
  return domain ? `${user.slice(0, 1)}•••@${domain}` : `${email.slice(0, 1)}•••`;
}

/** The addresses in the file: one a line, # comments and blanks skipped, lowercased. */
export function readAddresses(text) {
  const addresses = text
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith('#'));
  const problems = [];
  const bad = addresses.filter((a) => !EMAIL.test(a));
  if (bad.length) problems.push(`${bad.length} line(s) are not an email address: ${bad.map(mask).join(', ')}`);
  if (new Set(addresses).size !== addresses.length) problems.push('Each address must appear once.');
  return { addresses, problems };
}

/** How many addresses per provider (gmail.com 6, outlook.com 4, …), biggest first. */
export function providers(addresses) {
  const counts = new Map();
  for (const a of addresses) {
    const domain = a.split('@')[1];
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  return [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const dryRun = args.includes('--dry-run');
  const cleanup = args.includes('--cleanup');
  if (!file) {
    console.error('Usage: node scripts/send-test-codes.mjs addresses.txt [--dry-run | --cleanup]');
    process.exit(2);
  }

  const { addresses, problems } = readAddresses(readFileSync(file, 'utf8'));
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(2);
  }
  console.log(`${addresses.length} addresses. Providers: ${providers(addresses).map(([d, n]) => `${d} ${n}`).join(', ')}`);
  if (addresses.length !== 20) console.log(`Note: F-12 asks for 20; this list has ${addresses.length}.`);
  if (dryRun) {
    console.log('Dry run: nothing sent.');
    return;
  }

  const url = process.env.SUPABASE_URL;
  if (!url) {
    console.error('Set SUPABASE_URL to the staging project.');
    process.exit(2);
  }
  if (url.includes(PRODUCTION_REF)) {
    console.error('This is the production project. Run the delivery test against staging.');
    process.exit(2);
  }

  if (cleanup) {
    const service = process.env.SUPABASE_SERVICE_KEY;
    if (!service) {
      console.error('--cleanup needs SUPABASE_SERVICE_KEY (staging).');
      process.exit(2);
    }
    const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };
    const listed = await fetch(`${url}/auth/v1/admin/users?page=1&per_page=1000`, { headers: auth });
    if (!listed.ok) {
      console.error(`Could not list staging accounts: HTTP ${listed.status}`);
      process.exit(1);
    }
    const wanted = new Set(addresses);
    let removed = 0;
    let kept = 0;
    for (const user of (await listed.json()).users ?? []) {
      if (!wanted.has((user.email ?? '').toLowerCase())) continue;
      if (user.last_sign_in_at) {
        kept += 1;
        continue;
      }
      const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE', headers: auth });
      if (res.ok) removed += 1;
    }
    console.log(`Removed ${removed} test account(s) on staging; kept ${kept} that someone signed in to.`);
    return;
  }

  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) {
    console.error('Set SUPABASE_ANON_KEY to the staging public key.');
    process.exit(2);
  }

  const started = Date.now();
  const rows = [['n', 'address', 'sent_at', 'accepted', 'arrived (yes/no)', 'minutes to arrive', 'inbox or spam', 'logo and 6-digit code (yes/no)']];
  let accepted = 0;
  for (const [i, email] of addresses.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, GAP_MS));
    const response = await fetch(`${url}/auth/v1/otp`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, create_user: true }),
    });
    const at = new Date().toTimeString().slice(0, 8);
    if (response.ok) accepted += 1;
    const detail = response.ok ? 'sent' : `failed: HTTP ${response.status}`;
    rows.push([String(i + 1), mask(email), at, response.ok ? 'yes' : 'no', '', '', '', '']);
    console.log(`${String(i + 1).padStart(2)}  ${at}  ${mask(email).padEnd(28)}  ${detail}`);
  }

  const results = join(dirname(file), 'inbox-results.csv');
  writeFileSync(results, rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n') + '\n');
  const minutes = ((Date.now() - started) / 60000).toFixed(1);
  console.log(`\n${accepted} of ${addresses.length} accepted by Supabase in ${minutes} minutes.`);
  console.log(`Now ask each owner what arrived, and fill in ${results} (it holds masked addresses only).`);
  process.exit(accepted === addresses.length ? 0 : 1);
}

// Run directly (not imported by its test). pathToFileURL: the repo folder has a space in it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
