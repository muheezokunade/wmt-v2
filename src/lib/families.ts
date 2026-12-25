import { useQuery } from '@tanstack/react-query';
import { loadPeople } from './people';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

/** Buddy Families and buddy pairs (D-07, 07 C8). Building them is for owners and admins. */

export type Gender = 'brother' | 'sister' | null;
/** `joinedAt` is only read for the admins' lists: it's how they tell apart people with no name yet. */
/** `runs`: they own or help run the group. */
export type FamilyMember = { userId: string; firstName: string | null; gender: Gender; joinedAt?: string | null; runs?: boolean };
export type Pair = { id: string; a: string; b: string; kind: 'buddy' | 'support' };
export type Family = { id: string; name: string; members: FamilyMember[]; pairs: Pair[] };

/** "Amina" -> "AM"; no name yet -> "?" */
/** The old app says "Family Falah" (families move with that name): "Falah". Every other name is as it was. "Family 1", "Family A" and "Family of Ihsan" have nothing to turn round. */
export const familyName = (name: string): string => name.trim().replace(/^family\s+(?!of\b)(?=[^\s\d]{2})/i, '');

/** "Ihsan family", but "Test family" stays as it is (no "Test family family"), and "Family Falah" is "Falah family". */
export function familyTitle(name: string): string {
  const it = familyName(name);
  return /\bfamily$|^family\s/i.test(it) ? it : `${it} family`;
}

/** "Ihsan", from "Ihsan", "Ihsan family" or "Family Ihsan": where the word "family" is already beside it. */
export const familyShortName = (name: string): string => familyName(name).replace(/\s+family$/i, '') || name.trim();

export function initials(name: string | null): string {
  const clean = (name ?? '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/);
  return (parts.length > 1 ? (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '') : clean.slice(0, 2)).toUpperCase();
}

export function buddyOf(family: Family, userId: string): FamilyMember | null {
  const pair = family.pairs.find((p) => p.kind === 'buddy' && (p.a === userId || p.b === userId));
  if (!pair) return null;
  const other = pair.a === userId ? pair.b : pair.a;
  return family.members.find((m) => m.userId === other) ?? null;
}

/** A member's name for an admin. With no name yet it says when they joined, as Members does, so two of them aren't the same words. */
export function adminName(m: FamilyMember | undefined): string {
  if (m?.firstName) return m.firstName;
  if (!m?.joinedAt) return 'No name yet';
  return `No name yet, joined ${new Date(m.joinedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })}`;
}

async function loadFamilies(spaceId: string, onlyIds?: string[]): Promise<Family[]> {
  const db = supabase();
  let families = db.from('buddy_families').select('id, name').eq('space_id', spaceId).is('archived_at', null).order('name');
  if (onlyIds) families = families.in('id', onlyIds);
  const { data: fams, error } = await families;
  if (error) throw error;
  if (!fams?.length) return [];
  const ids = fams.map((f) => f.id as string);
  const [{ data: members, error: mErr }, { data: pairs, error: pErr }] = await Promise.all([
    db.from('buddy_family_members').select('family_id, user_id').in('family_id', ids).is('left_on', null),
    db.from('buddy_pairs').select('id, family_id, member_a, member_b, kind').in('family_id', ids).is('ended_on', null),
  ]);
  if (mErr) throw mErr;
  if (pErr) throw pErr;
  const byId = await loadPeople((members ?? []).map((m) => m.user_id as string));
  // In the order they read: "Family Falah" is under F for Falah.
  return fams.sort((a, b) => familyShortName(a.name as string).localeCompare(familyShortName(b.name as string))).map((f) => ({
    id: f.id as string,
    name: f.name as string,
    members: (members ?? [])
      .filter((m) => m.family_id === f.id)
      .map((m) => {
        const p = byId.get(m.user_id as string);
        return { userId: m.user_id as string, firstName: p?.first_name ?? null, gender: p?.gender ?? null };
      }),
    pairs: (pairs ?? [])
      .filter((p) => p.family_id === f.id)
      .map((p) => ({ id: p.id as string, a: p.member_a as string, b: p.member_b as string, kind: p.kind as Pair['kind'] })),
  }));
}

/** The signed-in member's family (RLS shows only their own). */
export function useMyFamily(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: ['my-family', spaceId, userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('buddy_family_members')
        .select('family_id')
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .is('left_on', null)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const [family] = await loadFamilies(spaceId, [data.family_id as string]);
      return family ?? null;
    },
  });
}

/** Every family in the Space, and the members not in one yet (owners and admins). */
export function useFamiliesAdmin(spaceId: string) {
  return useQuery({
    queryKey: ['families-admin', spaceId],
    queryFn: async () => {
      const families = await loadFamilies(spaceId);
      const inFamily = new Set(families.flatMap((f) => f.members.map((m) => m.userId)));
      const { data: memberships, error } = await supabase()
        .from('memberships')
        .select('user_id, created_at, role, solo_since')
        .eq('space_id', spaceId)
        .eq('status', 'active');
      if (error) throw error;
      const joined = new Map((memberships ?? []).map((m) => [m.user_id as string, m.created_at as string | null]));
      const running = new Set((memberships ?? []).filter((m) => m.role === 'owner' || m.role === 'admin').map((m) => m.user_id as string));
      // SOLO: a solo member has no family by choice, so isn't waiting for one: listed apart, never in "not in a family yet".
      const solo = new Set((memberships ?? []).filter((m) => (m as { solo_since?: string | null }).solo_since).map((m) => m.user_id as string));
      const free = (memberships ?? []).map((m) => m.user_id as string).filter((id) => !inFamily.has(id));
      const people = await loadPeople(free);
      const outside: FamilyMember[] = [...people.values()].map((p) => ({
        userId: p.id,
        firstName: p.first_name,
        gender: p.gender,
        joinedAt: joined.get(p.id) ?? null,
        ...(running.has(p.id) ? { runs: true } : {}),
      }));
      return {
        families: families.map((f) => ({ ...f, members: f.members.map((m) => ({ ...m, joinedAt: joined.get(m.userId) ?? null })) })),
        unassigned: outside.filter((m) => !solo.has(m.userId)),
        solo: outside.filter((m) => solo.has(m.userId)),
      };
    },
  });
}

const FAILURES: Record<string, string> = {
  not_allowed: 'Only the group owner and admins can build families.',
  family_full: 'That family already has ten members.',
  already_in_a_family: 'That member is already in a family.',
  not_a_member: "That person isn't an active member of this group.",
  mixed_gender_buddies: 'Buddies must both be brothers or both be sisters.',
  gender_unknown: "One of them hasn't said brother or sister yet.",
  not_in_family: 'Both must be in this family.',
  same_person: 'Pick two different members.',
  family_not_found: 'That family is no longer there.',
  reason_needed: 'Say why, in a few words. It goes in the audit log.',
  pair_changed: 'Someone has changed their buddies since you opened this. Look at what it says now, then pair them if you still want to.',
  already_in_that_family: "They're already in that family.",
  member_changed: 'Someone has moved this member since you opened this. Look at where they are now, then try again.',
};

export function familyMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  if (key) return FAILURES[key] ?? '';
  if (/duplicate key.*name/i.test(message)) return 'A family with that name already exists.';
  return wentWrong(error);
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

export const createFamily = (spaceId: string, name: string) => rpc('create_family', { p_space: spaceId, p_name: name }) as Promise<string>;
export const addFamilyMember = (familyId: string, userId: string) => rpc('add_family_member', { p_family: familyId, p_user: userId });
/** SOLO: `keepPair` keeps their buddy pair (the admin's choice); by default it ends, as before. */
export const removeFamilyMember = (familyId: string, userId: string, keepPair = false) =>
  rpc('remove_family_member', { p_family: familyId, p_user: userId, ...(keepPair ? { p_keep_pair: true } : {}) });
/** DEC-33: only owners and admins change Brother/Sister; a buddy pair it would make mixed ends. */
export const setMemberGender = (spaceId: string, userId: string, gender: 'brother' | 'sister') =>
  rpc('set_member_gender', { p_space: spaceId, p_user: userId, p_gender: gender });
/** The buddy pairs these two have now, as this page knows them: a new pair ends them. */
export const pairsEnded = (family: Family, ...ids: string[]) => family.pairs.filter((p) => p.kind === 'buddy' && (ids.includes(p.a) || ids.includes(p.b))).map((p) => p.id);
/** `ends`: the pairs the admin was told this one ends. Any other pair they have is never ended: it's refused (pair_changed). */
export const setBuddyPair = (familyId: string, one: string, two: string, kind: 'buddy' | 'support', ends: string[]) =>
  rpc('set_buddy_pair', { p_family: familyId, p_one: one, p_two: two, p_kind: kind, p_ends: ends });
