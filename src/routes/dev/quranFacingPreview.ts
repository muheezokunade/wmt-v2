import type { MushafPage } from '../../lib/quranReader';

// Medina page 2's printed line positions, for the facing-pages preview. QURAN-TEXT-OUT (Reviewer, #830 27 Dec 15:00): stand-ins, not the Qur'an: plain everyday words, and the app reads the real text from
// the Qur'an Worker only.
export const previewFacingPage: MushafPage = {
  page: 2,
  juz: 1,
  verses: [
    { key: "2:1", text: " حليب", audio: null },
    { key: "2:2", text: "نافذة حاسوب سرير دفتر غرفة طاولة رسالة", audio: null },
    { key: "2:3", text: "جسر مستشفى سرير مطبخ مخبز دراجة مفتاح نافذة", audio: null },
    { key: "2:4", text: "صورة مستشفى شاي دراجة نافذة معطف دراجة مكتب حاسوب قطار نافذة ملعب", audio: null },
    { key: "2:5", text: "هاتف مكتب طاولة حقيبة صباح كتاب مجلة حاسوب", audio: null },
  ],
  headings: [
    { before: 0, text: 'مساء', kind: 'surah' },
    { before: 0, text: 'شاشة سرير صورة كرسي', kind: 'bismillah' },
  ],
  surahs: [{ key: '2:1', name: 'مساء', bismillah: 'شاشة سرير صورة كرسي' }],
  lines: [
    [
      { key: "2:1", glyph: "مكتب", text: "حليب", n: 1 },
      { key: "2:1", glyph: "زهرة", text: "١" },
      { key: "2:2", glyph: "بيت", text: "نافذة", n: 1 },
      { key: "2:2", glyph: "قبعة", text: "مكتب", n: 2 },
      { key: "2:2", glyph: "تفاح", text: "سرير", n: 3 },
      { key: "2:2", glyph: "صيدلية", text: "كرسي", n: 4 },
      { key: "2:2", glyph: "طاولة", text: "سوق", n: 5 },
      { key: "2:2", glyph: "مفتاح", text: "مدينة", n: 6 },
    ],
    [
      { key: "2:2", glyph: "سرير", text: "صيدلية", n: 7 },
      { key: "2:2", glyph: "شاي", text: "٢" },
      { key: "2:3", glyph: "برتقال", text: "جسر", n: 1 },
      { key: "2:3", glyph: "صيدلية", text: "مستشفى", n: 2 },
      { key: "2:3", glyph: "قبعة", text: "معطف", n: 3 },
      { key: "2:3", glyph: "سيارة", text: "مطبخ", n: 4 },
      { key: "2:3", glyph: "كرسي", text: "مخبز", n: 5 },
    ],
    [
      { key: "2:3", glyph: "طالب", text: "دراجة", n: 6 },
      { key: "2:3", glyph: "رسالة", text: "قميص", n: 7 },
      { key: "2:3", glyph: "قهوة", text: "نافذة", n: 8 },
      { key: "2:3", glyph: "مكتب", text: "٣" },
      { key: "2:4", glyph: "مفتاح", text: "صورة", n: 1 },
      { key: "2:4", glyph: "مكتب", text: "مستشفى", n: 2 },
      { key: "2:4", glyph: "رسالة", text: "شاي", n: 3 },
      { key: "2:4", glyph: "زهرة", text: "دراجة", n: 4 },
    ],
    [
      { key: "2:4", glyph: "قميص", text: "بيت", n: 5 },
      { key: "2:4", glyph: "مساء", text: "معطف", n: 6 },
      { key: "2:4", glyph: "طالب", text: "دراجة", n: 7 },
      { key: "2:4", glyph: "كتاب", text: "مكتب", n: 8 },
      { key: "2:4", glyph: "مستشفى", text: "حديقة", n: 9 },
      { key: "2:4", glyph: "حديقة", text: "طائرة", n: 10 },
      { key: "2:4", glyph: "صباح", text: "سرير", n: 11 },
      { key: "2:4", glyph: "سوق", text: "ملعب", n: 12 },
      { key: "2:4", glyph: "بريد", text: "٤" },
    ],
    [
      { key: "2:5", glyph: "مطار", text: "غرفة", n: 1 },
      { key: "2:5", glyph: "حليب", text: "مكتب", n: 2 },
      { key: "2:5", glyph: "هاتف", text: "مدينة", n: 3 },
      { key: "2:5", glyph: "هاتف", text: "حقيبة", n: 4 },
      { key: "2:5", glyph: "جريدة", text: "طالب", n: 5 },
      { key: "2:5", glyph: "مدينة", text: "قلم", n: 6 },
    ],
    [
      { key: "2:5", glyph: "لوحة", text: "مجلة", n: 7 },
      { key: "2:5", glyph: "مكتب", text: "محطة", n: 8 },
      { key: "2:5", glyph: "متجر", text: "٥" },
    ],
  ],
};
