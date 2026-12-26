import { expect, it } from 'vitest';
import { arabicWithAyahNumber } from './ayahCard';

it.each(['٧٧', '﴿٧٧﴾', '۝٧٧', '۷۷\u200f', '۝'])('preserves the existing ayah ending %s', (ending) => {
  const arabic = 'نَعْمَلُ ' + ending;
  expect(arabicWithAyahNumber(arabic, '2:77')).toBe(arabic);
});

it('adds one marker when the source omits it', () => {
  expect(arabicWithAyahNumber('قُلْ هُوَ ٱللَّهُ أَحَدٌ', '112:1')).toBe('قُلْ هُوَ ٱللَّهُ أَحَدٌ ﴿١﴾');
  expect(arabicWithAyahNumber('نَعْمَلُ ١٧٧', '2:77')).toBe('نَعْمَلُ ١٧٧ ﴿٧٧﴾');
});

// CARD-NUMBER (Reviewer, #830 26 Dec 01:26): without the Hafs font, a bare number at the end is put in ﴿ ﴾.
it.each([
  ['نَعْمَلُ ٧٧', 'نَعْمَلُ ﴿٧٧﴾'],
  ['نَعْمَلُ\u00a0٧٧', 'نَعْمَلُ\u00a0﴿٧٧﴾'],
  ['نَعْمَلُ ۷۷\u200f', 'نَعْمَلُ ﴿۷۷﴾\u200f'],
  ['نَعْمَلُ 77', 'نَعْمَلُ ﴿77﴾'],
])('without the Hafs font, the bare number %j is put in brackets', (arabic, shown) => {
  expect(arabicWithAyahNumber(arabic, '2:77', false)).toBe(shown);
});

it.each(['﴿٧٧﴾', '۝٧٧', '۝'])('without the Hafs font, an ending already marked (%s) stays as it is', (ending) => {
  expect(arabicWithAyahNumber('نَعْمَلُ ' + ending, '2:77', false)).toBe('نَعْمَلُ ' + ending);
});

it('without the Hafs font, a number that isn’t this ayah’s stays, and the marker is added as before', () => {
  expect(arabicWithAyahNumber('نَعْمَلُ ١٧٧', '2:77', false)).toBe('نَعْمَلُ ١٧٧ ﴿٧٧﴾');
  expect(arabicWithAyahNumber('قُلْ هُوَ ٱللَّهُ أَحَدٌ', '112:1', false)).toBe('قُلْ هُوَ ٱللَّهُ أَحَدٌ ﴿١﴾');
});

it('with the Hafs font, the source’s bare number is left for the font to draw', () => {
  expect(arabicWithAyahNumber('نَعْمَلُ ٧٧', '2:77', true)).toBe('نَعْمَلُ ٧٧');
});
