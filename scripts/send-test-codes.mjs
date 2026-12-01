#!/usr/bin/env node
// F-12 delivery test: "20 codes sent to 20 outside addresses within 10 minutes all arrive".
//
// SENDS REAL EMAILS. Run it only with addresses whose owners agreed to receive a test code.
// Each address also gets an (unconfirmed) account on the project it is run against: use staging.
//
//   SUPABASE_URL=https://<staging-ref>.supabase.co SUPABASE_ANON_KEY=<staging anon key> \
//     node scripts/send-test-codes.mjs addresses.txt
//
// addresses.txt: one address per line (20 for the F-12 check). Codes go out 25 seconds apart,
// so 20 take about 8 minutes, inside the 10-minute window and the 100-an-hour limit.
// Then check each inbox (and spam folder) and note any that did not arrive.
import { readFileSync } from 'node:fs';

const [file] = process.argv.slice(2);
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_ANON_KEY;
const GAP_MS = 25_000;

if (!file || !url || !key) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/send-test-codes.mjs addresses.txt');
  process.exit(2);
}
if (/hnrqxljywcecfucvtyrh/.test(url)) {
  console.error('This is the production project. Run the delivery test against staging.');
  process.exit(2);
}

const addresses = readFileSync(file, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim().toLowerCase())
  .filter((line) => line && !line.startsWith('#'));
if (new Set(addresses).size !== addresses.length) {
  console.error('Each address must appear once.');
  process.exit(2);
}

const started = Date.now();
const results = [];
for (const [i, email] of addresses.entries()) {
  if (i > 0) await new Promise((resolve) => setTimeout(resolve, GAP_MS));
  const response = await fetch(`${url}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, create_user: true }),
  });
  const at = new Date().toISOString().slice(11, 19);
  const detail = response.ok ? 'sent' : `failed: HTTP ${response.status} ${(await response.text()).slice(0, 120)}`;
  results.push({ email, ok: response.ok });
  console.log(`${String(i + 1).padStart(2)}  ${at}  ${email}  ${detail}`);
}

const minutes = ((Date.now() - started) / 60000).toFixed(1);
const sent = results.filter((r) => r.ok).length;
console.log(`\n${sent} of ${results.length} accepted by Supabase in ${minutes} minutes. Now check that every inbox got its code.`);
process.exit(sent === results.length ? 0 : 1);
