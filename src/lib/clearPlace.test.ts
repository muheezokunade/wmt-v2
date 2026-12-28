import { expect, it } from 'vitest';
import { clearLift, keepOff, type Box } from './clearPlace';

const right = { left: 322, top: 700, right: 376, bottom: 754 };
const left = { left: 14, top: 700, right: 68, bottom: 754 };
const box = (x: number, y: number, width: number, height: number): Box => ({ left: x, top: y, right: x + width, bottom: y + height });
const WIDE = 234;
const rows = (tick: boolean) => keepOff(Array.from({ length: 14 }, (_, i) => ({ box: box(30, 60 + i * 52, 330, 52), tick })), WIDE);

it('nothing under it: the foot of the page', () => expect(clearLift(right, [])).toBe(0));
it('rows with ticks all the way down: over their names, never their ticks', () => {
  expect(clearLift(left, rows(true))).toBe(0);
  expect(clearLift(right, rows(true))).toBeNull();
});
it('rows that open something: over one end, the rest is there to tap', () => expect(clearLift(right, rows(false))).toBe(0));
it('a small button there: only as high as it must', () => {
  const small = keepOff([{ box: box(338, 730, 44, 44), tick: false }], WIDE);
  expect(clearLift(right, small)).toBe(24);
});
it('twice its own height at most: after that it’s not shown at that stop', () => {
  expect(clearLift(right, [box(338, 660, 44, 94)])).toBe(96);
  expect(clearLift(right, [box(338, 600, 44, 154)])).toBeNull();
});
it('it keeps its height while that’s clear, and moves when it isn’t', () => {
  expect(clearLift(right, [], 24)).toBe(24);
  expect(clearLift(right, [box(338, 670, 44, 20)], 24)).toBe(0);
});
it('a box from the browser, whose edges aren’t its own properties', () => {
  class Rect { get left() { return 30; } get right() { return 360; } get top() { return 700; } get bottom() { return 752; } }
  expect(clearLift({ ...right, top: 640, bottom: 760 }, keepOff([{ box: new Rect(), tick: true }], WIDE))).toBe(64);
});
