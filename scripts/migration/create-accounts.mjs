// MG-01, at the switch only: a Supabase Auth account for every member in the old app's export, so
// migration.run can match them by email. Created through the Auth admin API (never by writing
// auth.users), with the email confirmed and NO email sent: members first hear of v2 when Muheez
// announces it, and sign in with an email code or Google (same email) as usual.
//
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/migration/create-accounts.mjs old_users.csv --confirm
//
// Safe to run twice: an email that already has an account is skipped. Prints counts only.
import { readFile } from 'node:fs/promises';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** RFC 4180 CSV: quoted fields may hold commas, line breaks and doubled quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((value) => value !== '')) rows.push(row);
  return rows;
}

/** Emails from the export's old_users.csv (header row; the email column by name), lowercased, unique. */
export function emailsFrom(csv) {
  const [header = [], ...rows] = parseCsv(csv);
  const column = header.indexOf('email');
  if (column < 0) throw new Error('no email column');
  const emails = new Set();
  let skipped = 0;
  for (const row of rows) {
    const email = (row[column] ?? '').trim().toLowerCase();
    if (EMAIL.test(email)) emails.add(email);
    else skipped += 1;
  }
  return { emails: [...emails], skipped };
}

/** Creates the accounts that don't exist yet. Returns counts; never logs an email. */
export async function createAccounts(emails, { url, key, fetcher = fetch }) {
  const counts = { created: 0, existing: 0, failed: 0 };
  for (const email of emails) {
    const response = await fetcher(`${url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      // email_confirm: the address is the one they used in the old app; no invite or link is sent.
      body: JSON.stringify({ email, email_confirm: true, app_metadata: { moved_from: 'old-app' } }),
    });
    if (response.ok) counts.created += 1;
    else {
      const body = await response.json().catch(() => ({}));
      if (response.status === 422 && /already|exists|registered/i.test(String(body.msg ?? body.message ?? body.error_code ?? ''))) counts.existing += 1;
      else counts.failed += 1;
    }
  }
  return counts;
}

async function main() {
  const [file, flag] = process.argv.slice(2);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!file || !url || !key) throw new Error('usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node create-accounts.mjs old_users.csv --confirm');
  if (flag !== '--confirm') throw new Error('refusing without --confirm: this creates real accounts');
  const { emails, skipped } = emailsFrom(await readFile(file, 'utf8'));
  const counts = await createAccounts(emails, { url, key });
  console.log(JSON.stringify({ emails: emails.length, not_an_email: skipped, ...counts }));
  // Every member must get an account: a row that isn't an email is looked at before the move.
  if (counts.failed || skipped) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((error) => { console.error(error.message); process.exit(1); });
