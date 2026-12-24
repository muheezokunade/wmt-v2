import { addFamilyMember, buddyOf, familyMessage, setBuddyPair, type Family, type FamilyMember } from './families';

/** PLACE-TOGETHER (launch night): several members with no family put in one together, then buddies suggested for it. */
export const FAMILY_SIZE = 10;
export const roomIn = (family: Family | undefined) => Math.max(0, FAMILY_SIZE - (family?.members.length ?? 0));

export type Who = 'all' | 'sister' | 'brother';
/** Whoever joined first comes first, so nobody waits longer than someone who came after them. */
export const waiting = (members: FamilyMember[], who: Who) => members
  .filter((m) => who === 'all' || m.gender === who)
  .sort((a, b) => (a.joinedAt ?? '').localeCompare(b.joinedAt ?? '') || a.userId.localeCompare(b.userId));

/** The next ones waiting, up to `room`. The people who run the group are left for the admin to choose. */
export const nextOnes = (members: FamilyMember[], who: Who, room: number) => waiting(members, who).filter((m) => !m.runs).slice(0, room).map((m) => m.userId);

/** How many in the family would still have no buddy once these are in it and everyone who can be paired is. */
export const unpairedAfter = (family: Family | undefined, joining: FamilyMember[]) =>
  suggestPairs({ id: '', name: '', pairs: [], ...family, members: [...(family?.members ?? []), ...joining] }).left.length;

/** "7 sisters and 3 brothers", when both are chosen: families are often kept to one, and Everyone is what the list opens on. */
export function mixed(members: FamilyMember[]): string | null {
  const count = (g: 'sister' | 'brother') => { const n = members.filter((m) => m.gender === g).length; return n ? `${n} ${g}${n === 1 ? '' : 's'}` : null; };
  const [sisters, brothers] = [count('sister'), count('brother')];
  if (!sisters || !brothers) return null;
  const unset = members.filter((m) => !m.gender).length;
  return unset ? `${sisters}, ${brothers} and ${unset} not set` : `${sisters} and ${brothers}`;
}

/** Buddies for everyone in the family without one: sisters with sisters, brothers with brothers. Only a suggestion. */
export function suggestPairs(family: Family): { pairs: Array<[FamilyMember, FamilyMember]>; left: FamilyMember[] } {
  const free = waiting(family.members, 'all').filter((m) => !buddyOf(family, m.userId));
  const pairs: Array<[FamilyMember, FamilyMember]> = [];
  const left = free.filter((m) => !m.gender);
  for (const gender of ['sister', 'brother'] as const) {
    const same = free.filter((m) => m.gender === gender);
    for (let i = 0; i + 1 < same.length; i += 2) pairs.push([same[i]!, same[i + 1]!]);
    if (same.length % 2) left.push(same[same.length - 1]!);
  }
  return { pairs, left };
}

/** `done` counts what worked. `taken`: another admin was first, which is fine. `problem`: why it stopped. */
export type Outcome = { done: number; taken: number; problem: string | null };
const says = (err: unknown, key: string) => String(err instanceof Error ? err.message : err).includes(key);

/** One after another, so a full family stops it at once and nobody is asked for twice. */
export async function placeTogether(familyId: string, userIds: string[], onStep: (n: number) => void): Promise<Outcome> {
  const out: Outcome = { done: 0, taken: 0, problem: null };
  for (const [i, id] of userIds.entries()) {
    onStep(i + 1);
    try {
      await addFamilyMember(familyId, id);
      out.done += 1;
    } catch (err) {
      if (says(err, 'already_in_a_family')) { out.taken += 1; continue; }
      out.problem = familyMessage(err);
      break;
    }
  }
  return out;
}

/**
 * The pairs the admin saw and said yes to. `now` is the family read again a moment before, so a pair another admin has made
 * since isn't even asked for. One made after that is refused by set_buddy_pair (pair_changed). Either way it's left alone.
 */
export async function pairTogether(now: Family, pairs: Array<[string, string]>, onStep: (n: number) => void): Promise<Outcome> {
  const out: Outcome = { done: 0, taken: 0, problem: null };
  for (const [i, [one, two]] of pairs.entries()) {
    if (buddyOf(now, one) || buddyOf(now, two)) { out.taken += 1; continue; }
    onStep(i + 1);
    try {
      await setBuddyPair(now.id, one, two, 'buddy', []);
      out.done += 1;
    } catch (err) {
      if (says(err, 'pair_changed')) { out.taken += 1; continue; }
      out.problem = familyMessage(err);
      break;
    }
  }
  return out;
}
