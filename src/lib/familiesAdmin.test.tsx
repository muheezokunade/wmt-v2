// The Families page once asked memberships for a column it doesn't have (joined_at, which only admin_members() returns), so
// an admin saw "We couldn't load the families". The sample pages never ask the database, so this one does as it would.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { adminName, useFamiliesAdmin } from './families';

// SOLO: solo_since comes with 20270222860000_solo.sql, in the same release as this loader.
const COLUMNS = ['id', 'space_id', 'user_id', 'role', 'status', 'created_at', 'updated_at', 'family_visibility_at', 'solo_since'];

vi.mock('./supabase', () => ({
  supabase: () => ({
    rpc: () => Promise.resolve({ data: [{ id: 'u1', first_name: null, gender: null }, { id: 'u2', first_name: 'Solo', gender: 'sister' }], error: null }), // the names
    from: (table: string) => {
      let asked: string[] = [];
      const rows: Record<string, unknown[]> = { memberships: [{ user_id: 'u1', created_at: '2026-12-19T09:00:00Z' }, { user_id: 'u2', created_at: '2026-12-01T09:00:00Z', solo_since: '2026-12-20' }] };
      const query = {
        select: (columns: string) => { asked = columns.split(',').map((c) => c.trim()); return query; },
        eq: () => query, is: () => query, in: () => query, order: () => query,
        then: (done: (reply: unknown) => void) => {
          const missing = table === 'memberships' && asked.find((c) => !COLUMNS.includes(c));
          done(missing ? { data: null, error: new Error(`column memberships.${missing} does not exist`) } : { data: rows[table] ?? [], error: null });
        },
      };
      return query;
    },
  }),
}));

it('loads the members with no family, with the day each one joined', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useFamiliesAdmin('s1'), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.error).toBeNull();
  expect(result.current.data?.unassigned.map(adminName)).toEqual(['No name yet, joined 19 Dec']);
  // SOLO: a solo member isn't waiting for a family.
  expect(result.current.data?.solo.map(adminName)).toEqual(['Solo']);
});
