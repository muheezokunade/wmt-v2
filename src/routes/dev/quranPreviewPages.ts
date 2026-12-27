// Pages 604 and 1 for the reader preview (#99 follow-up 1: a whole page, not one ayah), in the Worker's shape. QURAN-TEXT-OUT
// (Reviewer, #830 27 Dec 15:00): stand-ins, not the Qur'an. Each word is a plain everyday word and each translation says it's a
// preview; the app reads the real text from the Qur'an Worker only.
import type { MushafPage, MushafVerse } from '../../lib/quranReader';

export const PREVIEW_PAGES: Record<number, MushafVerse[]> = {
  "604": [
    {
      "key": "112:1",
      "text": "مكتبة حديقة تفاح جريدة",
      "translation": "Preview: the translation of 112:1 shows here.",
      "audio": null
    },
    {
      "key": "112:2",
      "text": "تفاح حليب",
      "translation": null,
      "audio": null
    },
    {
      "key": "112:3",
      "text": "مفتاح معطف قهوة كرسي",
      "translation": null,
      "audio": null
    },
    {
      "key": "112:4",
      "text": "قهوة هاتف شارع خبز طريق",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:1",
      "text": "مكتبة معطف طائرة مدينة",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:2",
      "text": "مكتب كرة صيدلية طاولة",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:3",
      "text": "مطبخ كرة غرفة نافذة مفتاح",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:4",
      "text": "مطبخ كرة قلم مساء تفاح",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:5",
      "text": "مطبخ كرة صورة نافذة قميص",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:1",
      "text": "مكتبة معطف طائرة خبز",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:2",
      "text": "ملعب خبز",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:3",
      "text": "جسر خبز",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:4",
      "text": "مكتب كرة متجر رسالة",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:5",
      "text": "بيت نافذة مساء دراجة خبز",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:6",
      "text": "برتقال قميص معطف",
      "translation": null,
      "audio": null
    }
  ],
  "1": [
    {
      "key": "1:1",
      "text": "شاشة سرير صورة كرسي",
      "translation": "Preview: the translation of 1:1 shows here.",
      "audio": null
    },
    {
      "key": "1:2",
      "text": "طريق جسر طاولة سوق",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:3",
      "text": "صورة كرسي",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:4",
      "text": "قلم مفتاح ملعب",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:5",
      "text": "بيت ساعة طالب مجلة",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:6",
      "text": "خبز قلم صباح",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:7",
      "text": "متجر جسر حافلة جريدة مكتبة طريق جريدة كرة حافلة",
      "translation": null,
      "audio": null
    }
  ]
};

// The surahs that begin on each preview page, from Quran.com's chapter data (name_arabic, bismillah_pre).
export const PREVIEW_SURAHS: Record<number, NonNullable<MushafPage['surahs']>> = {
  "604": [
    {
      "key": "112:1",
      "name": "سيارة",
      "bismillah": "شاشة سرير صورة كرسي"
    },
    {
      "key": "113:1",
      "name": "جريدة",
      "bismillah": "شاشة سرير صورة كرسي"
    },
    {
      "key": "114:1",
      "name": "قميص",
      "bismillah": "شاشة سرير صورة كرسي"
    }
  ],
  "1": [
    {
      "key": "1:1",
      "name": "رسالة",
      "bismillah": null
    }
  ]
};
// The printed layout of each preview page (Bug 5: 15 lines that never wrap), from Quran.com's public API
// (code_v2, text_qpc_hafs, line_number) and its chapter data, filled as the Worker fills them.
export const PREVIEW_LAYOUT: Record<number, Pick<MushafPage, 'lines' | 'headings'>> = {"604": {"lines": [[{"key": "112:1", "glyph": "مكتب", "text": "معطف", "n": 1}, {"key": "112:1", "glyph": "زهرة", "text": "حديقة", "n": 2}, {"key": "112:1", "glyph": "بيت", "text": "تفاح", "n": 3}, {"key": "112:1", "glyph": "قبعة", "text": "جريدة", "n": 4}, {"key": "112:1", "glyph": "تفاح", "text": "١"}, {"key": "112:2", "glyph": "برتقال", "text": "تفاح", "n": 1}, {"key": "112:2", "glyph": "غرفة", "text": "حليب", "n": 2}, {"key": "112:2", "glyph": "كرسي", "text": "٢"}, {"key": "112:3", "glyph": "مستشفى", "text": "نافذة", "n": 1}, {"key": "112:3", "glyph": "مفتاح", "text": "مصباح", "n": 2}, {"key": "112:3", "glyph": "سرير", "text": "حذاء", "n": 3}, {"key": "112:3", "glyph": "شاي", "text": "هاتف", "n": 4}, {"key": "112:3", "glyph": "برتقال", "text": "٣"}], [{"key": "112:4", "glyph": "صيدلية", "text": "حذاء", "n": 1}, {"key": "112:4", "glyph": "قبعة", "text": "هاتف", "n": 2}, {"key": "112:4", "glyph": "سيارة", "text": "شارع", "n": 3}, {"key": "112:4", "glyph": "كرسي", "text": "خبز", "n": 4}, {"key": "112:4", "glyph": "طالب", "text": "تفاح", "n": 5}, {"key": "112:4", "glyph": "رسالة", "text": "٤"}], [{"key": "113:1", "glyph": "قهوة", "text": "معطف", "n": 1}, {"key": "113:1", "glyph": "مكتب", "text": "معطف", "n": 2}, {"key": "113:1", "glyph": "مفتاح", "text": "طائرة", "n": 3}, {"key": "113:1", "glyph": "مكتب", "text": "سوق", "n": 4}, {"key": "113:1", "glyph": "رسالة", "text": "١"}, {"key": "113:2", "glyph": "زهرة", "text": "مكتب", "n": 1}, {"key": "113:2", "glyph": "قميص", "text": "كرة", "n": 2}, {"key": "113:2", "glyph": "مساء", "text": "صيدلية", "n": 3}, {"key": "113:2", "glyph": "طالب", "text": "طاولة", "n": 4}, {"key": "113:2", "glyph": "كتاب", "text": "٢"}, {"key": "113:3", "glyph": "مستشفى", "text": "مطبخ", "n": 1}, {"key": "113:3", "glyph": "حديقة", "text": "كرة", "n": 2}], [{"key": "113:3", "glyph": "صباح", "text": "غرفة", "n": 3}, {"key": "113:3", "glyph": "سوق", "text": "نافذة", "n": 4}, {"key": "113:3", "glyph": "بريد", "text": "مفتاح", "n": 5}, {"key": "113:3", "glyph": "مطار", "text": "٣"}, {"key": "113:4", "glyph": "حليب", "text": "مطبخ", "n": 1}, {"key": "113:4", "glyph": "هاتف", "text": "كرة", "n": 2}, {"key": "113:4", "glyph": "هاتف", "text": "حليب", "n": 3}, {"key": "113:4", "glyph": "مدرسة", "text": "حاسوب", "n": 4}, {"key": "113:4", "glyph": "طاولة", "text": "جسر", "n": 5}, {"key": "113:4", "glyph": "مدينة", "text": "٤"}], [{"key": "113:5", "glyph": "لوحة", "text": "مطبخ", "n": 1}, {"key": "113:5", "glyph": "مكتب", "text": "كرة", "n": 2}, {"key": "113:5", "glyph": "متجر", "text": "صورة", "n": 3}, {"key": "113:5", "glyph": "مفتاح", "text": "نافذة", "n": 4}, {"key": "113:5", "glyph": "سيارة", "text": "قميص", "n": 5}, {"key": "113:5", "glyph": "صباح", "text": "٥"}], [{"key": "114:1", "glyph": "مكتب", "text": "معطف", "n": 1}, {"key": "114:1", "glyph": "صورة", "text": "معطف", "n": 2}, {"key": "114:1", "glyph": "برتقال", "text": "طائرة", "n": 3}, {"key": "114:1", "glyph": "مصباح", "text": "خبز", "n": 4}, {"key": "114:1", "glyph": "زهرة", "text": "١"}, {"key": "114:2", "glyph": "مطبخ", "text": "ملعب", "n": 1}, {"key": "114:2", "glyph": "حذاء", "text": "خبز", "n": 2}, {"key": "114:2", "glyph": "قهوة", "text": "٢"}, {"key": "114:3", "glyph": "غرفة", "text": "مجلة", "n": 1}], [{"key": "114:3", "glyph": "حافلة", "text": "خبز", "n": 2}, {"key": "114:3", "glyph": "مساء", "text": "٣"}, {"key": "114:4", "glyph": "سيارة", "text": "مكتب", "n": 1}, {"key": "114:4", "glyph": "دراجة", "text": "كرة", "n": 2}, {"key": "114:4", "glyph": "معطف", "text": "شارع", "n": 3}, {"key": "114:4", "glyph": "كتاب", "text": "رسالة", "n": 4}, {"key": "114:4", "glyph": "حقيبة", "text": "٤"}, {"key": "114:5", "glyph": "كرة", "text": "جسر", "n": 1}], [{"key": "114:5", "glyph": "معطف", "text": "جريدة", "n": 2}, {"key": "114:5", "glyph": "حاسوب", "text": "حاسوب", "n": 3}, {"key": "114:5", "glyph": "مخبز", "text": "دراجة", "n": 4}, {"key": "114:5", "glyph": "مستشفى", "text": "خبز", "n": 5}, {"key": "114:5", "glyph": "طاولة", "text": "٥"}], [{"key": "114:6", "glyph": "حذاء", "text": "برتقال", "n": 1}, {"key": "114:6", "glyph": "حليب", "text": "حاسوب", "n": 2}, {"key": "114:6", "glyph": "ساعة", "text": "معطف", "n": 3}, {"key": "114:6", "glyph": "متجر", "text": "٦"}]], "headings": [{"before": 0, "text": "سيارة", "kind": "surah"}, {"before": 0, "text": "مدرسة سرير غرفة كرسي", "kind": "bismillah"}, {"before": 2, "text": "جريدة", "kind": "surah"}, {"before": 2, "text": "مدرسة سرير غرفة كرسي", "kind": "bismillah"}, {"before": 5, "text": "قميص", "kind": "surah"}, {"before": 5, "text": "مدرسة سرير غرفة كرسي", "kind": "bismillah"}]}, "1": {"lines": [[{"key": "1:1", "glyph": "مكتب", "text": "مدرسة", "n": 1}, {"key": "1:1", "glyph": "زهرة", "text": "سرير", "n": 2}, {"key": "1:1", "glyph": "بيت", "text": "غرفة", "n": 3}, {"key": "1:1", "glyph": "قبعة", "text": "كرسي", "n": 4}, {"key": "1:1", "glyph": "تفاح", "text": "١"}], [{"key": "1:2", "glyph": "برتقال", "text": "كرسي", "n": 1}, {"key": "1:2", "glyph": "غرفة", "text": "جسر", "n": 2}, {"key": "1:2", "glyph": "كرسي", "text": "طاولة", "n": 3}, {"key": "1:2", "glyph": "مستشفى", "text": "كرسي", "n": 4}, {"key": "1:2", "glyph": "مفتاح", "text": "٢"}], [{"key": "1:3", "glyph": "سرير", "text": "غرفة", "n": 1}, {"key": "1:3", "glyph": "شاي", "text": "كرسي", "n": 2}, {"key": "1:3", "glyph": "برتقال", "text": "٣"}, {"key": "1:4", "glyph": "صيدلية", "text": "محطة", "n": 1}, {"key": "1:4", "glyph": "قبعة", "text": "بريد", "n": 2}, {"key": "1:4", "glyph": "سيارة", "text": "ملعب", "n": 3}, {"key": "1:4", "glyph": "كرسي", "text": "٤"}], [{"key": "1:5", "glyph": "طالب", "text": "بيت", "n": 1}, {"key": "1:5", "glyph": "رسالة", "text": "مدينة", "n": 2}, {"key": "1:5", "glyph": "قهوة", "text": "طالب", "n": 3}, {"key": "1:5", "glyph": "مكتب", "text": "ملعب", "n": 4}, {"key": "1:5", "glyph": "مفتاح", "text": "٥"}, {"key": "1:6", "glyph": "مكتب", "text": "شارع", "n": 1}], [{"key": "1:6", "glyph": "رسالة", "text": "قلم", "n": 2}, {"key": "1:6", "glyph": "زهرة", "text": "صباح", "n": 3}, {"key": "1:6", "glyph": "قميص", "text": "٦"}, {"key": "1:7", "glyph": "مساء", "text": "متجر", "n": 1}, {"key": "1:7", "glyph": "طالب", "text": "جسر", "n": 2}, {"key": "1:7", "glyph": "كتاب", "text": "مطبخ", "n": 3}], [{"key": "1:7", "glyph": "مستشفى", "text": "مكتب", "n": 4}, {"key": "1:7", "glyph": "حديقة", "text": "مصباح", "n": 5}, {"key": "1:7", "glyph": "صباح", "text": "جريدة", "n": 6}, {"key": "1:7", "glyph": "سوق", "text": "مكتب", "n": 7}], [{"key": "1:7", "glyph": "بريد", "text": "كرة", "n": 8}, {"key": "1:7", "glyph": "مطار", "text": "حافلة", "n": 9}, {"key": "1:7", "glyph": "حليب", "text": "٧"}]], "headings": [{"before": 0, "text": "رسالة", "kind": "surah"}]}};
