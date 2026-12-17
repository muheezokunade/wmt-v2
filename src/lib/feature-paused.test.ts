import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ accessToken: vi.fn(async () => 'token'), freshAccessToken: vi.fn(async () => 'token') }));
vi.stubEnv('VITE_PAYMENTS_URL', 'https://payments.example.test');
vi.stubEnv('VITE_FILES_URL', 'https://files.example.test');
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('F-13: a paused checkout is told apart from a Paystack failure', async () => {
  const { startCheckout, CheckoutError } = await import('./membership');
  const fetcher = vi.fn(async () => Response.json({ error: 'feature_paused' }, { status: 503 })) as unknown as typeof fetch;
  await expect(startCheckout('space-1', fetcher)).rejects.toEqual(new CheckoutError('paused'));
});

it('F-13: a paused upload is told apart from a server failure', async () => {
  const { uploadFile, FileError } = await import('./files');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'feature_paused' }, { status: 503 })));
  await expect(uploadFile({ spaceId: 'space-1', kind: 'reflection_note', blob: new Blob(['x'], { type: 'audio/webm' }), seconds: 3 }))
    .rejects.toEqual(new FileError('paused'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 503 })));
  await expect(uploadFile({ spaceId: 'space-1', kind: 'reflection_note', blob: new Blob(['x'], { type: 'audio/webm' }), seconds: 3 }))
    .rejects.toEqual(new FileError('server'));
});
