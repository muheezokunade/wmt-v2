import { describe, expect, it } from 'vitest';
import { familyShortName, familyTitle } from './families';

describe('family titles (D-15 follow-up)', () => {
  it('adds "family" only when the name doesn\'t already end with it', () => {
    expect(familyTitle('Ihsan')).toBe('Ihsan family');
    expect(familyTitle('Test family')).toBe('Test family');
    expect(familyTitle('The Sabr Family ')).toBe('The Sabr Family');
    expect(familyTitle('Familyhood')).toBe('Familyhood family');
  });

  it.each([
    ['Family Falah', 'Falah family', 'Falah'],
    [' family  Nur al-Huda ', 'Nur al-Huda family', 'Nur al-Huda'],
    ['Family Falah family', 'Falah family', 'Falah'],
    ['Falah', 'Falah family', 'Falah'],
    ['Falah family', 'Falah family', 'Falah'],
    ['Familyhood', 'Familyhood family', 'Familyhood'],
    // Nothing to turn round: "1 family", "A family" and "of Ihsan family" would read wrong.
    ['Family 1', 'Family 1', 'Family 1'],
    ['Family A', 'Family A', 'Family A'],
    ['Family of Ihsan', 'Family of Ihsan', 'Family of Ihsan'],
    ['Family', 'Family', 'Family'],
  ])('"%s", moved from the old app or not, reads "%s", or "%s" beside the word', (name, title, short) => {
    expect(familyTitle(name)).toBe(title);
    expect(familyShortName(name)).toBe(short);
  });
});
