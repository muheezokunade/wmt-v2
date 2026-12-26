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
  let people: unknown = { data: [{ id: 'admin-1', first_name: 'Shukrah', gender: null, time_zone: null }], error: null };
  rpc.mockImplementation(async (fn: string) => (fn === 'people' ? people : { data: false, error: null }));
  row.data = { reason: 'Asked for a break', deactivated_at: '2027-03-01T09:00:00Z', family_id: null, deactivated_by: 'admin-1' };
  expect(await load()).toMatchObject({ reason: 'Asked for a break', by: { first_name: 'Shukrah' }, rules_waiting: false });
  expect(rpc).toHaveBeenCalledWith('people', { p_ids: ['admin-1'] });
  people = { data: null, error: new Error('down') };
  expect(await load()).toMatchObject({ reason: 'Asked for a break', by: null });
  row.data = null;
  expect(await load()).toBeNull();
});

it('says whether their rules are still waiting (REACTIVATE-FEE), for the Reactivate sheet', async () => {
  rpc.mockImplementation(async (fn: string) => (fn === 'rules_waiting' ? { data: true, error: null } : { data: [], error: null }));
  row.data = { reason: 'Came over from the old app, switched off', deactivated_at: '2027-01-02T10:00:00Z', family_id: null, deactivated_by: null };
  expect(await load()).toMatchObject({ by: null, rules_waiting: true });
  expect(rpc).toHaveBeenCalledWith('rules_waiting', { p_space: 's', p_user: 'u' });
});
