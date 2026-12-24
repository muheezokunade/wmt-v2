import { expect, it } from 'vitest';
import { screenName } from './screenName';
import { zoneName } from '../lib/time';

it('N-118: says a screen by its own name, and leaves a path it has no name for', () => {
  expect(screenName('/today')).toBe('Today');
  expect(screenName('/grow/money')).toBe('Money · Grow');
  expect(screenName('/today/item/0a1b')).toBe('Missed day');
  expect(screenName('/no/such/page')).toBe('/no/such/page');
});
it('N-118: a time zone in plain words', () => {
  expect(zoneName('Africa/Lagos')).toBe('Lagos time');
  expect(zoneName('America/New_York')).toBe('New York time');
  expect(zoneName('UTC')).toBe('UTC time');
});
