import { describe, expect, it } from 'vitest';
import type { Family, FamilyMember } from './families';
import { mixed, nextOnes, roomIn, suggestPairs, unpairedAfter } from './placeTogether';

const m = (i: number, gender: FamilyMember['gender'], over: Partial<FamilyMember> = {}): FamilyMember => ({ userId: `u${String(i).padStart(3, '0')}`, firstName: `P${i}`, gender, joinedAt: `2026-12-30T19:${String(i % 60).padStart(2, '0')}:00Z`, ...over });
const family = (members: FamilyMember[], pairs: Family['pairs'] = []): Family => ({ id: 'f', name: 'Hilm', members, pairs });

describe('PLACE-TOGETHER', () => {
  it('the next ones: no more than the family has room for, first to join first, never whoever runs the group', () => {
    const all = Array.from({ length: 30 }, (_, i) => m(29 - i, i % 2 ? 'sister' : 'brother', i === 29 ? { runs: true } : {}));
    expect(nextOnes(all, 'all', roomIn(undefined))).toEqual(Array.from({ length: 10 }, (_, i) => `u${String(i + 1).padStart(3, '0')}`));
    expect(nextOnes(all, 'sister', roomIn(family(all.slice(0, 8))))).toHaveLength(2);
    expect(nextOnes(all, 'all', roomIn(family(all.slice(0, 10))))).toEqual([]);
  });
  it('pairs only sisters with sisters and brothers with brothers, each person once, and leaves existing pairs alone', () => {
    const all = [m(1, 'sister'), m(2, 'brother'), m(3, 'sister'), m(4, 'sister'), m(5, 'brother'), m(6, null), m(7, 'sister'), m(8, 'sister')];
    const { pairs, left } = suggestPairs(family(all, [{ id: 'p', a: 'u003', b: 'u008', kind: 'buddy' }, { id: 's', a: 'u001', b: 'u002', kind: 'support' }]));
    expect(pairs.map((p) => p.map((x) => x.userId))).toEqual([['u001', 'u004'], ['u002', 'u005']]);
    expect(left.map((x) => x.userId)).toEqual(['u006', 'u007']);
    for (const [a, b] of pairs) expect(a.gender).toBe(b.gender);
  });
  it('says beforehand how many would be left without a buddy, counting who is already in the family', () => {
    expect(unpairedAfter(undefined, [m(1, 'sister'), m(2, 'sister'), m(3, 'brother'), m(4, null)])).toBe(2);
    expect(unpairedAfter(family([m(5, 'brother')]), [m(1, 'sister'), m(2, 'sister'), m(3, 'brother')])).toBe(0);
  });
  it('counts everyone it says are chosen, and says nothing when they are all sisters or all brothers', () => {
    expect(mixed([m(1, 'sister'), m(2, 'sister'), m(3, 'brother')])).toBe('2 sisters and 1 brother');
    expect(mixed([m(1, 'sister'), m(2, 'sister'), m(3, 'brother'), m(4, null)])).toBe('2 sisters, 1 brother and 1 not set');
    expect(mixed([m(1, 'sister'), m(2, 'sister')])).toBeNull();
  });
});
