import { expect, it } from 'vitest';
import { arabicWithAyahNumber } from './ayahCard';

it.each(['٧٧', '﴿٧٧﴾', '۝٧٧', '۷۷\u200f', '۝'])('preserves the existing ayah ending %s', (ending) => {
  const arabic = 'مكتب ' + ending;
  expect(arabicWithAyahNumber(arabic, '2:77')).toBe(arabic);
});

it('adds one marker when the source omits it', () => {
  expect(arabicWithAyahNumber('مكتبة حديقة تفاح جريدة', '112:1')).toBe('مكتبة حديقة تفاح جريدة ﴿١﴾');
  expect(arabicWithAyahNumber('مكتب ١٧٧', '2:77')).toBe('مكتب ١٧٧ ﴿٧٧﴾');
});
