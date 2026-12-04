import { describe, expect, it } from 'vitest';
import { familyTitle } from './families';

describe('family titles (D-15 follow-up)', () => {
  it('adds "family" only when the name doesn\'t already end with it', () => {
    expect(familyTitle('Ihsan')).toBe('Ihsan family');
    expect(familyTitle('Test family')).toBe('Test family');
    expect(familyTitle('The Sabr Family ')).toBe('The Sabr Family');
    expect(familyTitle('Familyhood')).toBe('Familyhood family');
  });
});
