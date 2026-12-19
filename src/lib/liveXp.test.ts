import { describe, expect, it } from 'vitest';
import { dayXp, liveXp } from './today';

describe('XP-NOW: XP shows the moment it is earned', () => {
  it('adds today\'s XP while the day is open, and takes it back on an untick', () => {
    expect(liveXp(100, { closed: false, dayOff: false, perfect: true, met: true })).toBe(120);
    expect(liveXp(100, { closed: false, dayOff: false, perfect: false, met: true })).toBe(110);
    expect(liveXp(100, { closed: false, dayOff: false, perfect: false, met: false })).toBe(100);
  });
  it('adds nothing once the day has its result (already in the total) or on a day off', () => {
    expect(liveXp(120, { closed: true, dayOff: false, perfect: true, met: true })).toBe(120);
    expect(liveXp(100, { closed: false, dayOff: true, perfect: true, met: true })).toBe(100);
  });
  it('matches the day engine', () => {
    expect(dayXp(true, true)).toBe(20);
    expect(dayXp(false, true)).toBe(10);
    expect(dayXp(false, false)).toBe(0);
  });
});
