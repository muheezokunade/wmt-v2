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
 * The pairs the admin saw and said yes to. `now` is the family read again a moment before: set_buddy_pair ends the pair
 * someone already has, so a pair another admin has made since is left as it is, never replaced.
 */
export async function pairTogether(now: Family, pairs: Array<[string, string]>, onStep: (n: number) => void): Promise<Outcome> {
  const out: Outcome = { done: 0, taken: 0, problem: null };
  for (const [i, [one, two]] of pairs.entries()) {
    if (buddyOf(now, one) || buddyOf(now, two)) { out.taken += 1; continue; }
    onStep(i + 1);
    try {
      await setBuddyPair(now.id, one, two, 'buddy');
      out.done += 1;
    } catch (err) {
      out.problem = familyMessage(err);
      break;
    }
  }
  return out;
}
