// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { TIME_CHIPS, dismissPlaceCard, readPlaceState, savePlaceCard, showPlaceCard } from './actionTime';

describe('PLACE-ACTIONS: the "Place your actions" card', () => {
  beforeEach(() => window.localStorage.clear());

  it('offers the day in order, with "Any time" as a real choice', () => {
    expect(TIME_CHIPS.map((c) => c.label)).toEqual(['After Fajr', 'Morning', 'After Dhuhr', 'After Asr', 'After Maghrib', 'After Isha', 'Evening', 'Any time']);
  });

  it('shows for 3 or more any-time actions only', () => {
    expect(showPlaceCard({}, '2027-01-02', 2)).toBe(false);
    expect(showPlaceCard({}, '2027-01-02', 3)).toBe(true);
    expect(showPlaceCard({}, '2027-01-02', 8)).toBe(true);
  });

  it('"Not now" hides it for today; it comes back tomorrow; a second "Not now" is for good', () => {
    const once = dismissPlaceCard('u1', '2027-01-02');
    expect(showPlaceCard(once, '2027-01-02', 8)).toBe(false);
    expect(showPlaceCard(once, '2027-01-03', 8)).toBe(true);
    const twice = dismissPlaceCard('u1', '2027-01-03');
    expect(showPlaceCard(twice, '2027-01-04', 8)).toBe(false);
    expect(readPlaceState('u1').dismissed).toBe(2);
  });

  it('once saved it never comes back, even with any-time actions left', () => {
    expect(showPlaceCard(savePlaceCard('u1'), '2027-01-09', 8)).toBe(false);
  });

  it('is per member on a shared phone', () => {
    savePlaceCard('u1');
    expect(showPlaceCard(readPlaceState('u2'), '2027-01-02', 8)).toBe(true);
  });
});
