// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const says = { open: true, agreed: '2026-12-28', full: false, session: null };
vi.mock('./supabase', () => ({ supabase: () => ({ rpc: () => Promise.resolve({ data: says, error: null }) }) }));
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

// The build decides first: production's build has no coach address until the night it opens, whatever its database says.
it.each([['', false], ['https://coach.test', true]])('COACH: a build with the address "%s" offers it: %s', async (address, open) => {
  vi.stubEnv('VITE_COACH_URL', address);
  const { useCoach } = await import('./coach');
  const client = new QueryClient();
  const { result } = renderHook(() => useCoach('u'), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.data).toBeTruthy());
  // They can still stop and delete.
  expect(result.current.data).toMatchObject({ open, agreed: '2026-12-28' });
});
