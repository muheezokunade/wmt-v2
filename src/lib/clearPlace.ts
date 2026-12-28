/**
 * COACH-BUTTON: where the coach's button may rest. Never over a tick, a small button, or the end of a row, where its tick or
 * arrow is (people have lost ticks before). Over the words of a wide row only when nowhere near is clear: the rest of the row
 * is still there to tap.
 */
export type Box = { left: number; top: number; right: number; bottom: number };
export type Spot = { side: 'left' | 'right'; lift: number };

/** The end of a wide row: its tick or its arrow, and the finger that aims for it. */
const ROW_END = 72;
/** How far it goes out of its way for one line of words, in px. */
const LINE = 40;
const STEP = 12;
const HIGHEST = 156;
const over = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * `at`: the button on each side with no lift. `wide`: from this width on, something to tap is a row. `lines`: words they may be
 * reading, kept clear where a little higher or the other side will do. Null: nowhere is clear.
 */
export function clearPlace(at: Record<Spot['side'], Box>, taps: Box[], wide: number, now?: Spot | null, lines: Box[] = []): Spot | null {
  const cost = ({ side, lift }: Spot): number | null => {
    const it = { ...at[side], top: at[side].top - lift, bottom: at[side].bottom - lift };
    let words = 0;
    for (const tap of taps) {
      const row = tap.right - tap.left >= wide;
      // (Its edges by name: a DOMRect's can't be copied with a spread.)
      if (over(it, { left: row ? tap.right - ROW_END : tap.left, right: tap.right, top: tap.top, bottom: tap.bottom })) return null;
      if (row && over(it, tap)) words = 60;
    }
    for (const line of lines) if (over(it, line)) words += LINE;
    return words + lift + (side === 'left' ? 1 : 0);
  };
  // Where it is already, if that's still clear: it doesn't wander while the page changes under it.
  if (now && cost(now) !== null) return now;
  let best: Spot | null = null;
  let least = Infinity;
  for (let lift = 0; lift <= HIGHEST; lift += STEP) {
    for (const side of ['right', 'left'] as const) {
      const c = cost({ side, lift });
      if (c !== null && c < least) { best = { side, lift }; least = c; }
    }
  }
  return best;
}
