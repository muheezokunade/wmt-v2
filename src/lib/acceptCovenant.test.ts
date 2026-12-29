import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));
const { acceptCovenant } = await import('./onboarding');

// SHOWN (Reviewer, #830 28 Dec 12:59): the rules version on the screen goes with "I commit".
describe('acceptCovenant', () => {
  beforeEach(() => rpc.mockReset());

  it('sends the version that was shown', async () => {
    rpc.mockResolvedValueOnce({ data: '2027-01-01T10:00:00Z', error: null });
    await expect(acceptCovenant('s1', '2027-01')).resolves.toBe('2027-01-01T10:00:00Z');
    expect(rpc).toHaveBeenCalledWith('accept_covenant', { p_space: 's1', p_shown: '2027-01' });
  });

  it('on a database without the two-argument version (PGRST202), calls it as before', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
       .mockResolvedValueOnce({ data: '2026-12-31T10:00:00Z', error: null });
    await expect(acceptCovenant('s1', '2026-12')).resolves.toBe('2026-12-31T10:00:00Z');
    expect(rpc).toHaveBeenLastCalledWith('accept_covenant', { p_space: 's1' });
  });

  it('any other refusal is shown, not hidden', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'unknown_rules_version' } });
    await expect(acceptCovenant('s1', '2027-01')).rejects.toThrow('unknown_rules_version');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
