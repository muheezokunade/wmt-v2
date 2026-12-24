import { describe, expect, it } from 'vitest';
import { timeZones, zoneCity } from './you';

describe('time zones are shown by city (UX Auditor on #725 and #730)', () => {
  it.each([['Africa/Lagos', 'Lagos'], ['America/New_York', 'New York'], ['America/Argentina/Buenos_Aires', 'Buenos Aires'], ['UTC', 'UTC']])(
    '%s reads %s', (zone, city) => expect(zoneCity(zone)).toBe(city));
  it('Lagos first, then in order of city, no two alike', () => {
    const cities = timeZones().map(zoneCity);
    expect(cities[0]).toBe('Lagos');
    expect(cities.slice(1)).toEqual([...cities.slice(1)].sort((a, b) => a.localeCompare(b)));
    expect(new Set(cities).size).toBe(cities.length);
  });
});
