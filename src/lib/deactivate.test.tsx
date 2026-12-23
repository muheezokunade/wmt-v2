import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useDeactivation } from './deactivate';

const { rpc, row } = vi.hoisted(() => ({ rpc: vi.fn(), row: { data: null as unknown, error: null } }));
vi.mock('./supabase', () => {
  const query = { select: () => query, eq: () => query, is: () => query, maybeSingle: async () => row };
  return { supabase: () => ({ rpc, from: () => query }) };
});
const load = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useDeactivation('s', 'u'), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return result.current.data;
};

it('names the admin who did it through people(), and still shows the reason when the name can’t be read', async () => {
  row.data = { reason: 'Asked for a break', deactivated_at: '2027-03-01T09:00:00Z', family_id: null, deactivated_by: 'admin-1' };
  rpc.mockResolvedValueOnce({ data: [{ id: 'admin-1', first_name: 'Shukrah', gender: null, time_zone: null }], error: null });
  expect(await load()).toMatchObject({ reason: 'Asked for a break', by: { first_name: 'Shukrah' } });
  expect(rpc).toHaveBeenCalledWith('people', { p_ids: ['admin-1'] });
  rpc.mockResolvedValueOnce({ data: null, error: new Error('down') });
  expect(await load()).toMatchObject({ reason: 'Asked for a break', by: null });
  row.data = null;
  expect(await load()).toBeNull();
});
