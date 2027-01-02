import { expect, it, vi } from 'vitest';
import { arabicWithAyahNumber } from './ayahCard';

it.each(['٧٧', '﴿٧٧﴾', '۝٧٧', '۷۷\u200f', '۝'])('preserves the existing ayah ending %s', (ending) => {
  const arabic = 'نَعْمَلُ ' + ending;
  expect(arabicWithAyahNumber(arabic, '2:77')).toBe(arabic);
});

it('adds one marker when the source omits it', () => {
  expect(arabicWithAyahNumber('قُلْ هُوَ ٱللَّهُ أَحَدٌ', '112:1')).toBe('قُلْ هُوَ ٱللَّهُ أَحَدٌ ﴿١﴾');
  expect(arabicWithAyahNumber('نَعْمَلُ ١٧٧', '2:77')).toBe('نَعْمَلُ ١٧٧ ﴿٧٧﴾');
});

it.each([['can’t be had', '\u08f0', '\u08f1'], ['is in', '\u0657', '\u065e']])('the card, when the Mushaf’s font %s: the marks its font has, in the ayah and its words', async (when, first, second) => {
  // The source's open tanween, on bare letters: no ayah is written here.
  const faces: unknown[] = [];
  vi.stubGlobal('FontFace', class { family = 'Quran Foundation Hafs'; status = 'loaded'; load() { return when === 'is in' ? Promise.resolve(this) : Promise.reject(new Error('network')); } });
  Object.defineProperty(document, 'fonts', { configurable: true, value: { add: (face: unknown) => faces.push(face), load: () => Promise.resolve([]), forEach: (each: (face: unknown) => void) => faces.forEach(each) } });
  const drawn: string[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (text: string) => { drawn.push(text); return { width: 10 }; } } as never);
  vi.resetModules();
  const { ayahCardFits } = await import('./ayahCard');
  const card = { key: '1:1', arabic: 'ب\u0657 ت\u065e', size: 'feed' as const };
  await ayahCardFits(card);
  await ayahCardFits({ ...card, words: [{ position: 1, arabic: 'ب\u0657', meaning: 'one', audio: null }, { position: 2, arabic: 'ت\u065e', meaning: 'two', audio: null }] });
  const marks = new Set(drawn.join('').match(/[\u0656\u0657\u065e\u08f0-\u08f2]/g));
  expect([...marks].sort()).toEqual([first, second].sort());
  vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(document, 'fonts');
});
