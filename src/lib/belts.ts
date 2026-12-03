/** Belts by total XP (07 C10, DEC-13). */
export const BELTS = [
  { name: 'White', xp: 0, color: 'var(--belt-white)' },
  { name: 'Yellow', xp: 1000, color: 'var(--belt-yellow)' },
  { name: 'Green', xp: 4000, color: 'var(--belt-green)' },
  { name: 'Blue', xp: 9000, color: 'var(--belt-blue)' },
  { name: 'Brown', xp: 18000, color: 'var(--belt-brown)' },
  { name: 'Black', xp: 36000, color: 'var(--belt-black)' },
] as const;

export type Belt = (typeof BELTS)[number];

/** The belt for a total XP, and the next one (undefined at Black). */
export function beltFor(xp: number): { belt: Belt; index: number; next: Belt | undefined } {
  const index = BELTS.reduce((i, b, n) => (xp >= b.xp ? n : i), 0);
  return { belt: BELTS[index] ?? BELTS[0], index, next: BELTS[index + 1] };
}
