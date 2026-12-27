import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

// TODAY-ROOM (#965, Reviewer 27 Dec): the sign-in client is trimmed at build time (scripts/build/todayRoom.ts), so the
// BUILT app has to do the three things that use it, against the real local Supabase: sign in with an emailed code, set
// up an authenticator app, and sign out (with the server forgetting the session). Local stack only: a made-up admin (a Space has one owner) at
// @example.test, the code read from the local mail catcher (Mailpit), never staging or production.
const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_KEY: service, DB_URL: db } = process.env;
const MAIL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
const local = (u?: string) => {
  if (!u) return false;
  try { return ['127.0.0.1', 'localhost'].includes(new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname); } catch { return false; }
};
const ready = local(url) && local(db) && local(MAIL) && Boolean(anon && service);

// RFC 6238, 30-second steps, 6 digits, SHA-1: what Supabase Auth checks (as in scripts/security/mfa-api.mjs).
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/[\s=]+/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function makeAdmin(email: string): Promise<void> {
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: service!, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!res.ok) throw new Error(`Making the test admin failed: HTTP ${res.status}`);
  const { id } = (await res.json()) as { id: string };
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Unexpected user id');
  execFileSync('psql', [db!, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', `
    update public.profiles set first_name = 'Amina', gender = 'sister', adult_confirmed_at = now(), time_zone = 'Africa/Lagos',
           family_visibility_at = now() where id = '${id}';
    insert into public.memberships (space_id, user_id, role, status) select s.id, '${id}', 'admin', 'active' from public.spaces s where s.slug = 'wmt'
      on conflict (user_id, space_id) do update set role = 'admin', status = 'active';
    insert into public.onboarding (space_id, user_id, step, completed_at) select s.id, '${id}', 6, now() from public.spaces s where s.slug = 'wmt'
      on conflict (space_id, user_id) do update set step = 6, completed_at = now();`]);
}

/** The newest sign-in code sent to this address, from Mailpit. */
async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 40; i += 1) {
    const found = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).then((r) => r.json()) as { messages?: { ID: string }[] };
    const id = found.messages?.[0]?.ID;
    if (id) {
      const message = await fetch(`${MAIL}/api/v1/message/${id}`).then((r) => r.json()) as { Text?: string; HTML?: string };
      const code = `${message.Text ?? ''} ${message.HTML ?? ''}`.match(/\b(\d{8})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('No sign-in code reached the local mail catcher');
}

const session = (page: Page) => page.evaluate(() => localStorage.getItem('wmt-auth') ?? sessionStorage.getItem('wmt-auth'));

test.describe('the built app’s sign-in client, on the local stack', () => {
  test.skip(!ready, 'needs the local Supabase stack (SUPABASE_URL, keys, DB_URL and Mailpit on 127.0.0.1)');

  test('sign in with a code, set up an authenticator app, sign out', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'one sign-in is enough: the client is the same at every width');
    test.setTimeout(120_000);
    const email = `qa-e2e-auth-${Date.now().toString(36)}@example.test`;
    await makeAdmin(email);

    // 1. A code by email.
    await page.goto('/signin');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page).toHaveURL(/\/signin\/code/);
    await page.getByLabel('8-digit code', { exact: true }).pressSequentially(await codeFor(email));
    await expect(page).not.toHaveURL(/\/signin/, { timeout: 20_000 });
    expect(await session(page)).toContain('access_token');

    // 2. An authenticator app, then the admin page it opens.
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
    const secret = (await page.locator('code').first().textContent())?.trim() ?? '';
    expect(secret).toMatch(/^[A-Z2-7]{16,}=*$/);
    if (Date.now() % 30000 > 26000) await page.waitForTimeout(30000 - (Date.now() % 30000) + 200);
    await page.getByLabel('6-digit code from the app').fill(totp(secret));
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByRole('button', { name: 'Set up an authenticator app' })).toHaveCount(0);
    await expect(page.getByLabel('6-digit code from the app')).toHaveCount(0, { timeout: 15_000 });
    const aal = await page.evaluate(() => {
      const raw = localStorage.getItem('wmt-auth') ?? sessionStorage.getItem('wmt-auth') ?? '{}';
      const token = (JSON.parse(raw) as { access_token?: string }).access_token ?? '';
      return (JSON.parse(atob(token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/') ?? 'e30=')) as { aal?: string }).aal;
    });
    expect(aal).toBe('aal2');

    // 3. Sign out: the phone forgets the session and so does the server.
    const before = JSON.parse((await session(page)) ?? '{}') as { refresh_token?: string };
    expect(before.refresh_token).toBeTruthy();
    await page.goto('/you');
    const out = page.getByRole('button', { name: 'Sign out', exact: true });
    await out.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/signin/);
    expect(await session(page)).toBeNull();
    const reuse = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: anon!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: before.refresh_token }),
    });
    expect(reuse.status, 'the old session still works after Sign out').toBeGreaterThanOrEqual(400);
  });
});
