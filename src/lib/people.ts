import { supabase } from './supabase';

/**
 * M-PROFILES: what this app may know about someone else. Gender is null unless they're my buddy or I'm an admin of
 * their Space; time zone is null unless I'm an admin. My own full profile is useProfile (you.ts).
 */
export type Person = { id: string; first_name: string | null; gender: 'brother' | 'sister' | null; time_zone: string | null };

/** The API returns at most 1,000 rows, so a big Space is asked for in parts. */
const PART = 500;

export async function loadPeople(ids: Array<string | null | undefined>): Promise<Map<string, Person>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const parts = Array.from({ length: Math.ceil(wanted.length / PART) }, (_, i) => wanted.slice(i * PART, (i + 1) * PART));
  const answers = await Promise.all(parts.map((p_ids) => supabase().rpc('people', { p_ids })));
  const failed = answers.find((a) => a.error)?.error;
  if (failed) throw failed;
  return new Map(answers.flatMap((a) => (a.data ?? []) as Person[]).map((p) => [p.id, p]));
}

/** For a screen that must still work without names, such as what someone owes today: nobody, rather than an error. */
export const peopleOrNone = (ids: Array<string | null | undefined>) => loadPeople(ids).catch(() => new Map<string, Person>());
