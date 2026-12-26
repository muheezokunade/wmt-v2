import { describe, expect, it } from 'vitest';
import { repeatsTitle } from './repeatsTitle';

describe('repeatsTitle (P-09)', () => {
  it('sees a target the name already says', () => {
    expect(repeatsTitle('Drink 2 litres of water', '2 litres')).toBe(true);
    expect(repeatsTitle('Drink 2 litres of water', '2L')).toBe(true);
    expect(repeatsTitle('Read 10 pages', '10 pages a day')).toBe(true);
    expect(repeatsTitle('30-minute walk', '30 mins')).toBe(true);
    expect(repeatsTitle('Walk 6,000 steps', '6000 steps')).toBe(true);
    expect(repeatsTitle('Istighfar 100 times', '100x')).toBe(true);
  });
  it('keeps a target that adds something', () => {
    expect(repeatsTitle('Do Istighfar', '100 times')).toBe(false);
    expect(repeatsTitle('Read Quran', '2 pages')).toBe(false);
    expect(repeatsTitle('Drink 2 litres of water', '3 litres')).toBe(false);
    expect(repeatsTitle('Gym workout', '45 mins')).toBe(false);
    expect(repeatsTitle('Read 10 pages', '')).toBe(false);
  });
});
