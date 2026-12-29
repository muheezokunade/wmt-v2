import { expect, it } from 'vitest';
import { SQL, lines } from './sign-in-timing.mjs';

it('prints counts and milliseconds only, for the three sign-in paths', () => {
  expect(lines([
    { path: '/auth/v1/otp', status: 200, n: 4, p50: 900.4, p90: 1500, slowest: 2100 },
    { path: '/auth/v1/otp?email=someone@example.test', status: 200, n: 1, p50: 1, p90: 1, slowest: 1 },
    { path: '/auth/v1/user', status: 200, n: 9, p50: 1, p90: 1, slowest: 1 },
  ])).toEqual(['/auth/v1/otp 200: 4 · half within 900 ms · nine in ten within 1500 ms · slowest 2100 ms']);
  expect(lines(null)).toEqual([]);
});
it('asks for no address, person or IP', () => {
  expect(SQL).not.toMatch(/email|\bip\b|user_agent|headers|search|event_message|payload/i);
});
