import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ useAuth: () => ({ status: 'signed-in', user: { id: 'u1' } }) }));
vi.mock('./supabase', () => ({ isSupabaseConfigured: false, supabase: vi.fn() }));

it('G-20: a push arriving while the app is open refreshes the bell count (audit, 6 Dec)', async () => {
  const worker = new EventTarget();
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
  const { unreadKey, useUnreadCount } = await import('./inbox');
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  function Bell() { useUnreadCount(); return null; }
  render(<QueryClientProvider client={client}><Bell /></QueryClientProvider>);
  worker.dispatchEvent(new MessageEvent('message', { data: { type: 'something-else' } }));
  expect(invalidate).not.toHaveBeenCalled();
  worker.dispatchEvent(new MessageEvent('message', { data: { type: 'wmt-push' } }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: unreadKey('u1') });
});
