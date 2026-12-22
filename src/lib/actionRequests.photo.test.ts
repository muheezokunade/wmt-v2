import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));
vi.mock('./files', () => ({ uploadFile: vi.fn().mockResolvedValue({ id: 'photo-1' }) }));
import { requestActionChange } from './actionRequests';

afterEach(() => rpc.mockReset());
const ask = { spaceId: 's1', taskId: 't1', kind: 'delete' as const, after: null, reason: 'Work moved my mornings to the site office.' };
const photo = new File(['x'], 'letter.png', { type: 'image/png' });
const calls = () => rpc.mock.calls.map(([name, args]) => [name, (args as { p_file?: string }).p_file]);

describe('CHANGE-REQUEST: the photo of a refused request (Reviewer, 22 Dec)', () => {
  it('is thrown away, and the member still sees why the request was refused', async () => {
    rpc.mockImplementation((name: string) => Promise.resolve({ data: null, error: { message: name === 'request_action_change' ? 'already_waiting' : 'offline' } }));
    await expect(requestActionChange({ ...ask, photo })).rejects.toThrow('already_waiting');
    expect(calls()).toEqual([['request_action_change', undefined], ['discard_pause_photo', 'photo-1']]);
  });

  it('stays with a request that went in, and nothing is discarded without a photo', async () => {
    rpc.mockResolvedValue({ data: 'r1', error: null });
    await expect(requestActionChange({ ...ask, photo })).resolves.toBe('r1');
    rpc.mockResolvedValue({ data: null, error: { message: 'already_waiting' } });
    await expect(requestActionChange(ask)).rejects.toThrow('already_waiting');
    expect(calls().map(([name]) => name)).toEqual(['request_action_change', 'request_action_change']);
  });
});
