import type { AdminMember } from './adminMembers';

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
export const similarNames = (m: AdminMember, all: AdminMember[]) =>
  all.filter((x) => x.user_id !== m.user_id && nearlySameName(x.first_name, m.first_name)).map((x) => x.first_name ?? 'A member');

const joined = (iso: string | null | undefined) => {
  const when = iso ? new Date(iso) : null;
  return when && !Number.isNaN(when.getTime()) ? new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(when) : null;
};

/**
 * What tells a member apart when names are alike. There are no usernames in this app, so: the email where the owner can see
 * it, otherwise the month they joined.
 */
export const tellApart = (m: AdminMember): string | null => m.email ?? (joined(m.joined_at) ? `joined ${joined(m.joined_at)}` : null);

/** Under the name on the sheet (the name line already has the family): Admin if they are one, and what tells them apart. */
export function memberDetails(m: AdminMember): string {
  const role = m.role === 'owner' ? 'Owner' : m.role === 'admin' ? 'Admin' : null;
  return [role, tellApart(m)].filter(Boolean).join(' · ');
}
