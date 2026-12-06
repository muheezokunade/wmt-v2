import { expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ isSupabaseConfigured: false, supabase: vi.fn() }));

it('G-20: Today and Yesterday follow the member\'s time zone (audit, 6 Dec)', async () => {
  const { groupInbox } = await import('./inbox');
  // 23:30 UTC on the 9th is 00:30 on the 10th in Lagos, and 18:30 on the 9th in New York.
  const item = { id: 'n1', kind: 'system', title: 'Hello', body: 'b', url: '/today', send_after: '2027-03-09T23:30:00Z', read_at: null } as never;
  const now = Date.parse('2027-03-10T09:00:00Z');
  expect(groupInbox([item], now, 'Africa/Lagos').today).toHaveLength(1);
  expect(groupInbox([item], now, 'America/New_York').yesterday).toHaveLength(1);
});
