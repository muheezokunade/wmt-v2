import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));
vi.mock('./files', () => ({ uploadFile: vi.fn().mockResolvedValue({ id: 'photo-1' }) }));
import { requestPause } from './pauseRequests';

afterEach(() => rpc.mockReset());
const ask = { spaceId: 's1', start: '2027-03-11', end: '2027-03-12', allActions: true, taskIds: [], reason: 'Travelling for a family emergency.' };
const photo = new File(['x'], 'ticket.png', { type: 'image/png' });
const calls = () => rpc.mock.calls.map(([name, args]) => [name, (args as { p_file?: string }).p_file]);

describe('PAUSE-FOLLOWUPS: the photo of a refused request', () => {
  it('is thrown away, and she still sees why the request was refused', async () => {
    rpc.mockImplementation((name: string) => Promise.resolve(name === 'request_pause' ? { data: null, error: { message: 'overlaps_pause' } } : { data: null, error: { message: 'offline' } }));
    await expect(requestPause({ ...ask, photo })).rejects.toThrow('overlaps_pause');
    expect(calls()).toEqual([['request_pause', undefined], ['discard_pause_photo', 'photo-1']]);
  });

  it('stays with a request that went in, and nothing is discarded without a photo', async () => {
    rpc.mockResolvedValue({ data: 'r1', error: null });
    await expect(requestPause({ ...ask, photo })).resolves.toBe('r1');
    rpc.mockResolvedValue({ data: null, error: { message: 'overlaps_pause' } });
    await expect(requestPause(ask)).rejects.toThrow('overlaps_pause');
    expect(calls().map(([name]) => name)).toEqual(['request_pause', 'request_pause']);
  });
});
