/**
 * The right pronoun for a member (Muheez, 22 Dec): we know each member's gender, so use it. "They" only when it
 * isn't set yet.
 */
export type Gender = 'brother' | 'sister' | null | undefined;

export function pronouns(gender: Gender): { subject: string; object: string; possessive: string } {
  if (gender === 'brother') return { subject: 'he', object: 'him', possessive: 'his' };
  if (gender === 'sister') return { subject: 'she', object: 'her', possessive: 'her' };
  return { subject: 'they', object: 'them', possessive: 'their' };
}

/** For the start of a sentence: "She", "His". */
export const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
