import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ accessToken: vi.fn(async () => 'token'), freshAccessToken: vi.fn(async () => 'token') }));
vi.stubEnv('VITE_PAYMENTS_URL', 'https://payments.example.test');
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('A-05: a checkout still opening, or a renewal being charged, is told apart from a Paystack failure', async () => {
  const { startCheckout, CheckoutError } = await import('./membership');
  for (const reason of ['checkout_open', 'renewal_pending'] as const) {
    const fetcher = vi.fn(async () => Response.json({ error: reason }, { status: 409 })) as unknown as typeof fetch;
    await expect(startCheckout('space-1', fetcher)).rejects.toEqual(new CheckoutError(reason));
  }
});

it('MONEY-AFTER-STOPPING: an old tab, after cancelling, says there is nothing to pay rather than that Paystack failed', async () => {
  const { startCheckout, CheckoutError } = await import('./membership');
  const fetcher = vi.fn(async () => Response.json({ error: 'already_leaving' }, { status: 409 })) as unknown as typeof fetch;
  await expect(startCheckout('space-1', fetcher)).rejects.toEqual(new CheckoutError('leaving'));
});
