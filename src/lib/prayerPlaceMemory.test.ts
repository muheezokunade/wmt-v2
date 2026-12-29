import { beforeEach, describe, expect, it } from 'vitest';
import { forgetPlace, rememberPlace, rememberedPlace } from './prayerPlaceMemory';

beforeEach(() => window.localStorage.clear());

describe('PRAYER-STILL: the place a member last used on this phone', () => {
  it('is kept per member, as the times\' key only', () => {
    expect(rememberedPlace('a')).toBeNull();
    rememberPlace('a', '@6.45,3.39|3');
    rememberPlace('b', '@9.00,7.00|2');
    expect(rememberedPlace('a')).toBe('@6.45,3.39|3');
    expect(rememberedPlace('b')).toBe('@9.00,7.00|2');
    expect(rememberedPlace(null)).toBeNull();
    expect(window.localStorage.getItem('wmt.prayer-place.v1')).not.toMatch(/\d\.\d{3}/);   // never finer than 2 decimals
  });

  it('keeps only a location, and forgets it when they stop using one', () => {
    rememberPlace('a', 'lagos|nigeria|3');
    expect(rememberedPlace('a')).toBeNull();
    rememberPlace('a', '@6.45,3.39|3');
    rememberPlace('a', 'lagos|nigeria|3');
    expect(rememberedPlace('a')).toBeNull();
    rememberPlace('a', '@6.45,3.39|3');
    rememberPlace('a', null);
    expect(rememberedPlace('a')).toBeNull();
    expect(window.localStorage.getItem('wmt.prayer-place.v1')).toBeNull();
  });

  it('signing out forgets only that member\'s place', () => {
    rememberPlace('a', '@6.45,3.39|3');
    rememberPlace('b', '@9.00,7.00|2');
    forgetPlace('a');
    expect(rememberedPlace('a')).toBeNull();
    expect(rememberedPlace('b')).toBe('@9.00,7.00|2');
  });

  it('carries on when storage is blocked or spoiled', () => {
    window.localStorage.setItem('wmt.prayer-place.v1', 'not json');
    expect(rememberedPlace('a')).toBeNull();
    rememberPlace('a', '@6.45,3.39|3');
    expect(rememberedPlace('a')).toBe('@6.45,3.39|3');
  });
});
