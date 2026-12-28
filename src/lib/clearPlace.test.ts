import { expect, it } from 'vitest';
import { clearPlace, type Box } from './clearPlace';

const at = { right: { left: 322, top: 700, right: 376, bottom: 754 }, left: { left: 14, top: 700, right: 68, bottom: 754 } };
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
const WIDE = 234;

it('nothing under it: the bottom right corner', () => {
  expect(clearPlace(at, [box(30, 100, 330, 52)], WIDE)).toEqual({ side: 'right', lift: 0 });
});
it('rows all the way down: the left, over their words and never their ticks', () => {
  const rows = Array.from({ length: 14 }, (_, i) => box(30, 60 + i * 52, 330, 52));
  expect(clearPlace(at, rows, WIDE)?.side).toBe('left');
});
it('a small button in the corner: a little higher, or the other side', () => {
  expect(clearPlace(at, [box(338, 710, 44, 44)], WIDE)).toEqual({ side: 'left', lift: 0 });
  expect(clearPlace(at, [box(338, 710, 44, 44), box(30, 710, 102, 46)], WIDE)).toEqual({ side: 'right', lift: 48 });
});
it('it stays where it is while that’s clear, and moves when it isn’t', () => {
  expect(clearPlace(at, [], WIDE, { side: 'left', lift: 24 })).toEqual({ side: 'left', lift: 24 });
  expect(clearPlace(at, [box(20, 690, 60, 44)], WIDE, { side: 'left', lift: 24 })).toEqual({ side: 'right', lift: 0 });
});
it('small buttons everywhere: nowhere', () => {
  expect(clearPlace(at, Array.from({ length: 80 }, (_, i) => box((i % 5) * 80, Math.floor(i / 5) * 50, 78, 48)), WIDE)).toBeNull();
});
it('a box from the browser, whose edges aren’t its own properties', () => {
  class Rect { get left() { return 30; } get right() { return 360; } get top() { return 700; } get bottom() { return 752; } }
  expect(clearPlace(at, [new Rect()], WIDE)?.side === 'right' && clearPlace(at, [new Rect()], WIDE)?.lift === 0).toBe(false);
});
it('a little higher or the other side, rather than on words they’re reading', () => {
  const line = box(300, 745, 60, 20);
  expect(clearPlace(at, [], WIDE, null, [line])).toEqual({ side: 'left', lift: 0 });
  expect(clearPlace(at, [], WIDE, null, [line, box(20, 700, 40, 50)])).toEqual({ side: 'right', lift: 12 });
});
