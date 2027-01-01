import { describe, expect, it } from 'vitest';
import type { AdminMember } from './adminMembers';
import { findMembers, toFind } from './findMembers';

const who = (first_name: string | null, family_name: string | null = null, solo = false) => toFind({ user_id: `${first_name}${family_name}`, first_name, family_name, solo } as AdminMember, []);
const all = [who('Khadijah', 'Family Falah'), who("Na'imah", 'Al-Noor'), who('Zainab', 'Sabr'), who('Zaynab', 'Al-Noor'), who('Aisha', 'Sabr'), who('Aisha', 'Al-Noor'), who('Hadi', null, true), who(null)];
const names = (typed: string) => findMembers(typed, all).map((m) => m.label());

describe('FIND-MEMBER: finding a member by a few letters', () => {
  it('nothing typed finds nobody', () => {
    expect(names('')).toEqual([]);
    expect(names('  - ')).toEqual([]);
  });
  it.each([
    ['aish', ['Aisha · Sabr', 'Aisha · Al-Noor']],
    ['AISHA noor', ['Aisha · Al-Noor']],
    ['had', ['Hadi · solo', 'Khadijah · Falah']], // starts with it first, then inside
    ['naim', ["Na'imah · Al-Noor"]],
    ['na’im', ["Na'imah · Al-Noor"]],
    ['falah', ['Khadijah · Falah']],
    ['al-noor', ["Na'imah · Al-Noor", 'Zaynab · Al-Noor', 'Aisha · Al-Noor']],
    ['zainab', ['Zainab · Sabr', 'Zaynab · Al-Noor']], // a letter apart comes after
    ['solo', ['Hadi · solo']],
    ['a member', ['A member · no family']],
    ['xyz', []],
  ])('%s', (typed, expected) => expect(names(typed)).toEqual(expected));
});
