import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ accessToken: vi.fn(async () => 'stale'), freshAccessToken: vi.fn(async () => 'fresh') }));
vi.stubEnv('VITE_PAYMENTS_URL', 'https://payments.example.test');
afterEach(() => vi.clearAllMocks());

it('Bug 3: a refused stored sign-in is refreshed once and the payment starts', async () => {
  const { startCheckout } = await import('./membership');
  const seen: string[] = [];
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    const bearer = String((init?.headers as Record<string, string>).Authorization);
    seen.push(bearer);
    return bearer === 'Bearer fresh'
      ? Response.json({ access_code: 'ACCESS', reference: 'wmt_abc' })
      : Response.json({ error: 'not_signed_in', auth_status: 403, auth_code: 'bad_jwt' }, { status: 401 });
  }) as unknown as typeof fetch;
  expect(await startCheckout('space-1', fetcher)).toEqual({ access_code: 'ACCESS', reference: 'wmt_abc' });
  expect(seen).toEqual(['Bearer stale', 'Bearer fresh']);
});

it('Bug 3: when Auth refuses the Worker’s own key, the member is not told to sign in again', async () => {
  const { startCheckout, CheckoutError } = await import('./membership');
  const fetcher = vi.fn(async () => Response.json({ error: 'not_signed_in', auth_status: 401, auth_code: 'invalid_api_key' }, { status: 401 })) as unknown as typeof fetch;
  await expect(startCheckout('space-1', fetcher)).rejects.toEqual(new CheckoutError('server'));
});
