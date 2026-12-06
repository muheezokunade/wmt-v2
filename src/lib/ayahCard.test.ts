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
