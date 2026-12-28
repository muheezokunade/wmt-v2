/**
 * COACH-BUTTON: how high the coach's button must stand to rest clear. It has one side on each page and rises only as far as it
 * must, twice its own height at most, so they find it without looking. Never over a tick or a small button: people have
 * lost ticks before. It may rest on part of a wide row, as the rest of that row is still there to tap.
 */
export type Box = { left: number; top: number; right: number; bottom: number };
export type Tap = { box: Box; tick: boolean };

/** The end of a row that's ticked: its circle, and the finger that aims for it. */
const TICK_END = 72;
const STEP = 8;
/** About its own height where that's enough; twice it rather than not being there. */
const HIGHEST = 120;
const over = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** What it mustn't rest on. `wide`: from this width on, something to tap is a row. (Edges by name: a DOMRect's can't be spread.) */
export const keepOff = (taps: Tap[], wide: number): Box[] => taps.flatMap(({ box, tick }) => {
  const { left, top, right, bottom } = box;
  if (right - left < wide) return [box];
  return tick ? [{ left: right - TICK_END, top, right, bottom }] : [];
});

/** `at`: the button with no lift. `now`: where it is, which it keeps while that's clear. Null: not clear, so it isn't shown. */
export function clearLift(at: Box, off: Box[], now?: number | null): number | null {
  const clear = (lift: number) => {
    const it = { ...at, top: at.top - lift, bottom: at.bottom - lift };
    return !off.some((box) => over(it, box));
  };
  if (typeof now === 'number' && clear(now)) return now;
  for (let lift = 0; lift <= HIGHEST; lift += STEP) if (clear(lift)) return lift;
  return null;
}
