import { expect, it, vi } from 'vitest';

// Each read for Membership names the signed-in person.
const asked: Array<{ table: string; by: Record<string, unknown> }> = [];
vi.mock('./supabase', () => ({
  isSupabaseConfigured: true,
  supabase: () => ({
    from: (table: string) => {
      const q = { table, by: {} as Record<string, unknown> };
      asked.push(q);
      const chain: object = new Proxy({}, {
        get: (_, name) => name === 'then' ? undefined
          : name === 'maybeSingle' ? async () => ({ data: null, error: null })
            : (key: string, value: unknown) => { if (name === 'eq') q.by[key] = value; return chain; },
      });
      return chain;
    },
  }),
}));

it('asks only for the person’s own membership and card', async () => {
  const { fetchMembershipNow } = await import('./membership');
  await fetchMembershipNow('space', 'me');
  expect(asked.find((q) => q.table === 'subscriptions')?.by).toMatchObject({ user_id: 'me' });
  expect(asked.find((q) => q.table === 'payment_methods')?.by).toMatchObject({ 'customer.user_id': 'me' });
});
