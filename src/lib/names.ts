/** How a family's and a member's name are shown. In a file of its own because Today's first download needs this much of families.ts and no more. */

/** "Ihsan family", but "Test family" stays as it is (no "Test family family"). */
export function familyTitle(name: string): string {
  return /\bfamily$/i.test(name.trim()) ? name.trim() : `${name.trim()} family`;
}

/** "Amina" -> "AM"; no name yet -> "?" */
export function initials(name: string | null): string {
  const clean = (name ?? '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/);
  return (parts.length > 1 ? (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '') : clean.slice(0, 2)).toUpperCase();
}
