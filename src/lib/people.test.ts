import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPeople, peopleOrNone } from './people';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));

const person = (id: string) => ({ id, first_name: id.toUpperCase(), gender: null, time_zone: null });
beforeEach(() => { rpc.mockReset().mockImplementation(async (_: string, a: { p_ids: string[] }) => ({ data: a.p_ids.map(person), error: null })); });

describe('M-PROFILES: other people', () => {
  it('asks once for each person and skips the empty ones', async () => {
    const people = await loadPeople(['a', 'b', 'a', null, undefined]);
    expect(rpc.mock.calls).toEqual([['people', { p_ids: ['a', 'b'] }]]);
    expect(people.get('b')?.first_name).toBe('B');
  });

  it('asks nothing when there is nobody to ask about', async () => {
    expect((await loadPeople([null])).size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('gets everyone in a Space of more than 1,000, the most rows one answer holds', async () => {
    const people = await loadPeople(Array.from({ length: 1201 }, (_, i) => `m${i}`));
    expect(people.size).toBe(1201);
    expect(Math.max(...rpc.mock.calls.map(([, a]) => a.p_ids.length))).toBeLessThanOrEqual(1000);
  });

  it('a failure is an error, or nobody where the screen must still work', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('down') });
    await expect(loadPeople(['a'])).rejects.toThrow('down');
    expect((await peopleOrNone(['a'])).size).toBe(0);
  });

  // The profiles table is for my own row. Someone else's city or deletion request must never be a select away.
  it('no screen reads other people from the profiles table', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
    const bad = files.filter((f) => {
      const code = readFileSync(join('src', f), 'utf8');
      const reads = code.match(/from\('profiles'\)\s*\.select\([^)]*\)\s*\.\w+\([^)]*\)/g) ?? [];
      return /profiles!\w+\(/.test(code) || reads.some((r) => !/\.eq\('id', userId as string\)$/.test(r));
    });
    expect(bad).toEqual([]);
  });
});
