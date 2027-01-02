import { memberOption, type AdminMember } from './adminMembers';

/** Letters to change, add or take away to turn one name into the other, ignoring capitals and spaces at the ends. */
export function nameDistance(a: string, b: string): number {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[y.length]!;
}

/** END-PAUSE (Reviewer, #830 07:06, c599): names the same or one or two letters apart, so an admin can't tell them apart. */
export const nearlySameName = (a: string | null, b: string | null) => Boolean(a && b && a.trim() && b.trim() && nameDistance(a, b) <= 2);

/** The other members whose names are nearly the same as this one's. */
export const similarMembers = (m: AdminMember, all: AdminMember[]) =>
  all.filter((x) => x.user_id !== m.user_id && nearlySameName(x.first_name, m.first_name));
export const similarNames = (m: AdminMember, all: AdminMember[]) => similarMembers(m, all).map((x) => x.first_name ?? 'A member');

const joined = (iso: string | null | undefined) => {
  const when = iso ? new Date(iso) : null;
  return when && !Number.isNaN(when.getTime()) ? new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(when) : null;
};

/**
 * What tells a member apart when names are alike. There are no usernames in this app, so: the email where the owner can see
 * it, otherwise the month they joined.
 */
export const tellApart = (m: AdminMember): string | null => m.email ?? (joined(m.joined_at) ? `joined ${joined(m.joined_at)}` : null);

/** c599: a member in a list to choose from, with what tells apart every name that has a near match, not only identical ones. */
export function memberChoice(m: AdminMember, all: AdminMember[]): string {
  const label = memberOption(m, all);
  const apart = tellApart(m);
  return apart && similarNames(m, all).length > 0 && !label.endsWith(apart) ? `${label} · ${apart}` : label;
}

/** Under the name on the sheet (the name line already has the family): Admin if they are one, and what tells them apart. */
export function memberDetails(m: AdminMember): string {
  const role = m.role === 'owner' ? 'Owner' : m.role === 'admin' ? 'Admin' : null;
  return [role, tellApart(m)].filter(Boolean).join(' · ');
}

/** "(Sabr, joined Nov 2026)": what sets one member apart, in brackets. */
export function apartWords(m: AdminMember, familyWord: (name: string) => string): string {
  return `(${[m.family_name ? familyWord(m.family_name) : 'no family', tellApart(m)].filter(Boolean).join(', ')})`;
}

/**
 * c605: "Zaynab has a similar name (Sabr, joined Nov 2026). You've chosen Zainab (Sabr, joined Dec 2026)." Null when no
 * other name is near.
 */
export function similarLine(m: AdminMember, all: AdminMember[], familyWord: (name: string) => string): string | null {
  const others = similarMembers(m, all);
  if (!others.length) return null;
  const chosen = `You’ve chosen ${m.first_name ?? 'this member'} ${apartWords(m, familyWord)}.`;
  if (others.length === 1) return `${others[0]!.first_name ?? 'A member'} has a similar name ${apartWords(others[0]!, familyWord)}. ${chosen}`;
  const listed = others.map((x) => `${x.first_name ?? 'A member'} ${apartWords(x, familyWord)}`);
  return `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]} have similar names. ${chosen}`;
}
