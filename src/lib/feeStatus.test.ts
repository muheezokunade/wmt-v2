import { beforeEach, expect, it, vi } from 'vitest';

// NO-FEE (930000; Reviewer, #830 08:42): a missing function is "nothing to say"; any other failure is a failure, never a fee.
let answer: { data: unknown; error: { code?: string; message: string } | null; status: number } = { data: null, error: null, status: 200 };
vi.mock('./supabase', () => ({ isSupabaseConfigured: true, supabase: () => ({ rpc: async () => answer }) }));
beforeEach(() => { answer = { data: null, error: null, status: 200 }; });

it('a member made free: no_fee', async () => {
  const { fetchFeeStatus } = await import('./membership');
  answer = { data: { exempt: true, why: 'no_fee' }, error: null, status: 200 };
  expect(await fetchFeeStatus('space')).toBe('no_fee');
});

it('a database without the function: null, and the page is as it was', async () => {
  const { fetchFeeStatus } = await import('./membership');
  answer = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_fee_status' }, status: 404 };
  expect(await fetchFeeStatus('space')).toBeNull();
});

it('a dropped connection or a server error throws, so nobody is shown a fee by mistake', async () => {
  const { fetchFeeStatus } = await import('./membership');
  answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 };
  await expect(fetchFeeStatus('space')).rejects.toBeTruthy();
  answer = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 };
  await expect(fetchFeeStatus('space')).rejects.toBeTruthy();
});
