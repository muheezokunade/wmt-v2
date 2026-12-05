// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createAccounts, emailsFrom, parseCsv } from './create-accounts.mjs';

describe('creating accounts at the switch (MG-01)', () => {
  it('reads unique, lowercased emails from the export and skips what is not an email', () => {
    const csv = 'id,email,is_active,is_admin,created_at\n1,Amina@Example.test,t,f,2026-03-01\n2,amina@example.test,t,f,2026-03-01\n3,not an email,t,f,\n4,"yusuf@example.test",t,f,\n';
    expect(emailsFrom(csv)).toEqual({ emails: ['amina@example.test', 'yusuf@example.test'], skipped: 1 });
  });

  it('parses quoted fields with commas, quotes and line breaks before the email column (review of #118)', () => {
    const csv = 'name,email,note\r\n"Okunade, Muheez",Muheez@Example.test,"said ""hi""\nthere"\r\n"Bello, Amina",amina@example.test,\r\n';
    expect(parseCsv(csv)).toEqual([
      ['name', 'email', 'note'],
      ['Okunade, Muheez', 'Muheez@Example.test', 'said "hi"\nthere'],
      ['Bello, Amina', 'amina@example.test', ''],
    ]);
    expect(emailsFrom(csv)).toEqual({ emails: ['muheez@example.test', 'amina@example.test'], skipped: 0 });
  });

  it('creates confirmed accounts with no email sent, skips ones that exist, and counts failures', async () => {
    const calls = [];
    const fetcher = vi.fn(async (url, init) => {
      calls.push({ url, init });
      const { email } = JSON.parse(init.body);
      if (email === 'old@example.test') return new Response(JSON.stringify({ code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' }), { status: 422 });
      if (email === 'bad@example.test') return new Response('{}', { status: 500 });
      return new Response('{}', { status: 200 });
    });
    const counts = await createAccounts(['new@example.test', 'old@example.test', 'bad@example.test'], { url: 'https://db.example.test', key: 'mock-key', fetcher });
    expect(counts).toEqual({ created: 1, existing: 1, failed: 1 });
    expect(calls[0].url).toBe('https://db.example.test/auth/v1/admin/users');
    expect(JSON.parse(calls[0].init.body)).toEqual({ email: 'new@example.test', email_confirm: true, app_metadata: { moved_from: 'old-app' } });
  });
});
