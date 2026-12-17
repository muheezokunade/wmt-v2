// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runEmail, transportFor, type EmailEnv } from './email';

const ENV: EmailEnv = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', EMAIL_SEND: 'true', APP_ORIGIN: 'https://app.example.test' };
afterEach(() => vi.unstubAllGlobals());

describe('reminder emails (D-08, switched off until a provider is chosen)', () => {
  it('does nothing while EMAIL_SEND is off or no provider is set', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const send = vi.fn();
    expect(await runEmail({ ...ENV, EMAIL_SEND: undefined }, send)).toMatchObject({ mode: 'dry-run', claimed: 0 });
    expect(await runEmail(ENV, null)).toMatchObject({ mode: 'dry-run', claimed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('ships no provider yet: transportFor gives none, whatever is set', () => {
    expect(transportFor({ ...ENV, EMAIL_PROVIDER: 'anything' })).toBeNull();
  });

  it('sends each claimed reminder once, with a link into the app, and reports back', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.endsWith('/claim_emails')) {
        return Response.json([
          { id: 'n1', email: 'a@example.test', title: 'One hour to the lock', body: '2 more and today counts.', url: '/today' },
          { id: 'n2', email: 'b@example.test', title: 'Your reflection is due', body: 'Due 9am.', url: '/today/item/x' },
        ]);
      }
      return new Response(null, { status: 204 });
    }));
    const send = vi.fn(async (m: { to: string }) => (m.to === 'b@example.test' ? { ok: false, error: 'HTTP 500' } : { ok: true }));
    expect(await runEmail(ENV, send)).toEqual({ mode: 'sent', claimed: 2, sent: 1, failed: 1 });
    expect(send).toHaveBeenCalledWith({ to: 'a@example.test', subject: 'One hour to the lock',
      text: '2 more and today counts.\n\nOpen WMT: https://app.example.test/today\n\nYou get this email because WMT couldn\'t reach your phone. Turn notifications on in Settings to get these on your phone instead.' });
    expect(calls.find((c) => c.url.endsWith('/claim_emails'))?.body).toEqual({ p_limit: 10 });
    expect(calls.filter((c) => c.url.endsWith('/report_email')).map((c) => c.body)).toEqual([
      { p_id: 'n1', p_sent: true, p_error: null },
      { p_id: 'n2', p_sent: false, p_error: 'HTTP 500' },
    ]);
  });
});
