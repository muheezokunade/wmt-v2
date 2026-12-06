// The full text of pages 604 and 1 for the reader preview (#99 follow-up 1: a whole page, not one
// ayah), as Quran.com's public API gives it (text_uthmani). No provider credentials are used.
import type { MushafPage, MushafVerse } from '../../lib/quranReader';

export const PREVIEW_PAGES: Record<number, MushafVerse[]> = {
  "604": [
    {
      "key": "112:1",
      "text": "قُلْ هُوَ ٱللَّهُ أَحَدٌ",
      "translation": "Say: He is Allah, the One.",
      "audio": null
    },
    {
      "key": "112:2",
      "text": "ٱللَّهُ ٱلصَّمَدُ",
      "translation": null,
      "audio": null
    },
    {
      "key": "112:3",
      "text": "لَمْ يَلِدْ وَلَمْ يُولَدْ",
      "translation": null,
      "audio": null
    },
    {
      "key": "112:4",
      "text": "وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:1",
      "text": "قُلْ أَعُوذُ بِرَبِّ ٱلْفَلَقِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:2",
      "text": "مِن شَرِّ مَا خَلَقَ",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:3",
      "text": "وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:4",
      "text": "وَمِن شَرِّ ٱلنَّفَّـٰثَـٰتِ فِى ٱلْعُقَدِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "113:5",
      "text": "وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:1",
      "text": "قُلْ أَعُوذُ بِرَبِّ ٱلنَّاسِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:2",
      "text": "مَلِكِ ٱلنَّاسِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:3",
      "text": "إِلَـٰهِ ٱلنَّاسِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:4",
      "text": "مِن شَرِّ ٱلْوَسْوَاسِ ٱلْخَنَّاسِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:5",
      "text": "ٱلَّذِى يُوَسْوِسُ فِى صُدُورِ ٱلنَّاسِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "114:6",
      "text": "مِنَ ٱلْجِنَّةِ وَٱلنَّاسِ",
      "translation": null,
      "audio": null
    }
  ],
  "1": [
    {
      "key": "1:1",
      "text": "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ",
      "translation": "In the name of Allah, the Most Compassionate, the Most Merciful.",
      "audio": null
    },
    {
      "key": "1:2",
      "text": "ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:3",
      "text": "ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:4",
      "text": "مَـٰلِكِ يَوْمِ ٱلدِّينِ",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:5",
      "text": "إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:6",
      "text": "ٱهْدِنَا ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ",
      "translation": null,
      "audio": null
    },
    {
      "key": "1:7",
      "text": "صِرَٰطَ ٱلَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ ٱلْمَغْضُوبِ عَلَيْهِمْ وَلَا ٱلضَّآلِّينَ",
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
      "name": "الإخلاص",
      "bismillah": "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ"
    },
    {
      "key": "113:1",
      "name": "الفلق",
      "bismillah": "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ"
    },
    {
      "key": "114:1",
      "name": "الناس",
      "bismillah": "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ"
    }
  ],
  "1": [
    {
      "key": "1:1",
      "name": "الفاتحة",
      "bismillah": null
    }
  ]
};
// The printed layout of each preview page (Bug 5: 15 lines that never wrap), from Quran.com's public API
// (code_v2, text_qpc_hafs, line_number) and its chapter data, filled as the Worker fills them.
export const PREVIEW_LAYOUT: Record<number, Pick<MushafPage, 'lines' | 'headings'>> = {"604": {"lines": [[{"key": "112:1", "glyph": "ﱁ", "text": "قُلۡ", "n": 1}, {"key": "112:1", "glyph": "ﱂ", "text": "هُوَ", "n": 2}, {"key": "112:1", "glyph": "ﱃ", "text": "ٱللَّهُ", "n": 3}, {"key": "112:1", "glyph": "ﱄ", "text": "أَحَدٌ", "n": 4}, {"key": "112:1", "glyph": "ﱅ", "text": "١"}, {"key": "112:2", "glyph": "ﱆ", "text": "ٱللَّهُ", "n": 1}, {"key": "112:2", "glyph": "ﱇ", "text": "ٱلصَّمَدُ", "n": 2}, {"key": "112:2", "glyph": "ﱈ", "text": "٢"}, {"key": "112:3", "glyph": "ﱉ", "text": "لَمۡ", "n": 1}, {"key": "112:3", "glyph": "ﱊ", "text": "يَلِدۡ", "n": 2}, {"key": "112:3", "glyph": "ﱋ", "text": "وَلَمۡ", "n": 3}, {"key": "112:3", "glyph": "ﱌ", "text": "يُولَدۡ", "n": 4}, {"key": "112:3", "glyph": "ﱍ", "text": "٣"}], [{"key": "112:4", "glyph": "ﱎ", "text": "وَلَمۡ", "n": 1}, {"key": "112:4", "glyph": "ﱏ", "text": "يَكُن", "n": 2}, {"key": "112:4", "glyph": "ﱐ", "text": "لَّهُۥ", "n": 3}, {"key": "112:4", "glyph": "ﱑ", "text": "كُفُوًا", "n": 4}, {"key": "112:4", "glyph": "ﱒ", "text": "أَحَدُۢ", "n": 5}, {"key": "112:4", "glyph": "ﱓ", "text": "٤"}], [{"key": "113:1", "glyph": "ﱔ", "text": "قُلۡ", "n": 1}, {"key": "113:1", "glyph": "ﱕ", "text": "أَعُوذُ", "n": 2}, {"key": "113:1", "glyph": "ﱖ", "text": "بِرَبِّ", "n": 3}, {"key": "113:1", "glyph": "ﱗ", "text": "ٱلۡفَلَقِ", "n": 4}, {"key": "113:1", "glyph": "ﱘ", "text": "١"}, {"key": "113:2", "glyph": "ﱙ", "text": "مِن", "n": 1}, {"key": "113:2", "glyph": "ﱚ", "text": "شَرِّ", "n": 2}, {"key": "113:2", "glyph": "ﱛ", "text": "مَا", "n": 3}, {"key": "113:2", "glyph": "ﱜ", "text": "خَلَقَ", "n": 4}, {"key": "113:2", "glyph": "ﱝ", "text": "٢"}, {"key": "113:3", "glyph": "ﱞ", "text": "وَمِن", "n": 1}, {"key": "113:3", "glyph": "ﱟ", "text": "شَرِّ", "n": 2}], [{"key": "113:3", "glyph": "ﱠ", "text": "غَاسِقٍ", "n": 3}, {"key": "113:3", "glyph": "ﱡ", "text": "إِذَا", "n": 4}, {"key": "113:3", "glyph": "ﱢ", "text": "وَقَبَ", "n": 5}, {"key": "113:3", "glyph": "ﱣ", "text": "٣"}, {"key": "113:4", "glyph": "ﱤ", "text": "وَمِن", "n": 1}, {"key": "113:4", "glyph": "ﱥ", "text": "شَرِّ", "n": 2}, {"key": "113:4", "glyph": "ﱦ", "text": "ٱلنَّفَّٰثَٰتِ", "n": 3}, {"key": "113:4", "glyph": "ﱧ", "text": "فِي", "n": 4}, {"key": "113:4", "glyph": "ﱨ", "text": "ٱلۡعُقَدِ", "n": 5}, {"key": "113:4", "glyph": "ﱩ", "text": "٤"}], [{"key": "113:5", "glyph": "ﱪ", "text": "وَمِن", "n": 1}, {"key": "113:5", "glyph": "ﱫ", "text": "شَرِّ", "n": 2}, {"key": "113:5", "glyph": "ﱬ", "text": "حَاسِدٍ", "n": 3}, {"key": "113:5", "glyph": "ﱭ", "text": "إِذَا", "n": 4}, {"key": "113:5", "glyph": "ﱮ", "text": "حَسَدَ", "n": 5}, {"key": "113:5", "glyph": "ﱯ", "text": "٥"}], [{"key": "114:1", "glyph": "ﱰ", "text": "قُلۡ", "n": 1}, {"key": "114:1", "glyph": "ﱱ", "text": "أَعُوذُ", "n": 2}, {"key": "114:1", "glyph": "ﱲ", "text": "بِرَبِّ", "n": 3}, {"key": "114:1", "glyph": "ﱳ", "text": "ٱلنَّاسِ", "n": 4}, {"key": "114:1", "glyph": "ﱴ", "text": "١"}, {"key": "114:2", "glyph": "ﱵ", "text": "مَلِكِ", "n": 1}, {"key": "114:2", "glyph": "ﱶ", "text": "ٱلنَّاسِ", "n": 2}, {"key": "114:2", "glyph": "ﱷ", "text": "٢"}, {"key": "114:3", "glyph": "ﱸ", "text": "إِلَٰهِ", "n": 1}], [{"key": "114:3", "glyph": "ﱹ", "text": "ٱلنَّاسِ", "n": 2}, {"key": "114:3", "glyph": "ﱺ", "text": "٣"}, {"key": "114:4", "glyph": "ﱻ", "text": "مِن", "n": 1}, {"key": "114:4", "glyph": "ﱼ", "text": "شَرِّ", "n": 2}, {"key": "114:4", "glyph": "ﱽ", "text": "ٱلۡوَسۡوَاسِ", "n": 3}, {"key": "114:4", "glyph": "ﱾ", "text": "ٱلۡخَنَّاسِ", "n": 4}, {"key": "114:4", "glyph": "ﱿ", "text": "٤"}, {"key": "114:5", "glyph": "ﲀ", "text": "ٱلَّذِي", "n": 1}], [{"key": "114:5", "glyph": "ﲁ", "text": "يُوَسۡوِسُ", "n": 2}, {"key": "114:5", "glyph": "ﲂ", "text": "فِي", "n": 3}, {"key": "114:5", "glyph": "ﲃ", "text": "صُدُورِ", "n": 4}, {"key": "114:5", "glyph": "ﲄ", "text": "ٱلنَّاسِ", "n": 5}, {"key": "114:5", "glyph": "ﲅ", "text": "٥"}], [{"key": "114:6", "glyph": "ﲆ", "text": "مِنَ", "n": 1}, {"key": "114:6", "glyph": "ﲇ", "text": "ٱلۡجِنَّةِ", "n": 2}, {"key": "114:6", "glyph": "ﲈ", "text": "وَٱلنَّاسِ", "n": 3}, {"key": "114:6", "glyph": "ﲉ", "text": "٦"}]], "headings": [{"before": 0, "text": "الإخلاص", "kind": "surah"}, {"before": 0, "text": "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ", "kind": "bismillah"}, {"before": 2, "text": "الفلق", "kind": "surah"}, {"before": 2, "text": "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ", "kind": "bismillah"}, {"before": 5, "text": "الناس", "kind": "surah"}, {"before": 5, "text": "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ", "kind": "bismillah"}]}, "1": {"lines": [[{"key": "1:1", "glyph": "ﱁ", "text": "بِسۡمِ", "n": 1}, {"key": "1:1", "glyph": "ﱂ", "text": "ٱللَّهِ", "n": 2}, {"key": "1:1", "glyph": "ﱃ", "text": "ٱلرَّحۡمَٰنِ", "n": 3}, {"key": "1:1", "glyph": "ﱄ", "text": "ٱلرَّحِيمِ", "n": 4}, {"key": "1:1", "glyph": "ﱅ", "text": "١"}], [{"key": "1:2", "glyph": "ﱆ", "text": "ٱلۡحَمۡدُ", "n": 1}, {"key": "1:2", "glyph": "ﱇ", "text": "لِلَّهِ", "n": 2}, {"key": "1:2", "glyph": "ﱈ", "text": "رَبِّ", "n": 3}, {"key": "1:2", "glyph": "ﱉ", "text": "ٱلۡعَٰلَمِينَ", "n": 4}, {"key": "1:2", "glyph": "ﱊ", "text": "٢"}], [{"key": "1:3", "glyph": "ﱋ", "text": "ٱلرَّحۡمَٰنِ", "n": 1}, {"key": "1:3", "glyph": "ﱌ", "text": "ٱلرَّحِيمِ", "n": 2}, {"key": "1:3", "glyph": "ﱍ", "text": "٣"}, {"key": "1:4", "glyph": "ﱎ", "text": "مَٰلِكِ", "n": 1}, {"key": "1:4", "glyph": "ﱏ", "text": "يَوۡمِ", "n": 2}, {"key": "1:4", "glyph": "ﱐ", "text": "ٱلدِّينِ", "n": 3}, {"key": "1:4", "glyph": "ﱑ", "text": "٤"}], [{"key": "1:5", "glyph": "ﱒ", "text": "إِيَّاكَ", "n": 1}, {"key": "1:5", "glyph": "ﱓ", "text": "نَعۡبُدُ", "n": 2}, {"key": "1:5", "glyph": "ﱔ", "text": "وَإِيَّاكَ", "n": 3}, {"key": "1:5", "glyph": "ﱕ", "text": "نَسۡتَعِينُ", "n": 4}, {"key": "1:5", "glyph": "ﱖ", "text": "٥"}, {"key": "1:6", "glyph": "ﱗ", "text": "ٱهۡدِنَا", "n": 1}], [{"key": "1:6", "glyph": "ﱘ", "text": "ٱلصِّرَٰطَ", "n": 2}, {"key": "1:6", "glyph": "ﱙ", "text": "ٱلۡمُسۡتَقِيمَ", "n": 3}, {"key": "1:6", "glyph": "ﱚ", "text": "٦"}, {"key": "1:7", "glyph": "ﱛ", "text": "صِرَٰطَ", "n": 1}, {"key": "1:7", "glyph": "ﱜ", "text": "ٱلَّذِينَ", "n": 2}, {"key": "1:7", "glyph": "ﱝ", "text": "أَنۡعَمۡتَ", "n": 3}], [{"key": "1:7", "glyph": "ﱞ", "text": "عَلَيۡهِمۡ", "n": 4}, {"key": "1:7", "glyph": "ﱟ", "text": "غَيۡرِ", "n": 5}, {"key": "1:7", "glyph": "ﱠ", "text": "ٱلۡمَغۡضُوبِ", "n": 6}, {"key": "1:7", "glyph": "ﱡ", "text": "عَلَيۡهِمۡ", "n": 7}], [{"key": "1:7", "glyph": "ﱢ", "text": "وَلَا", "n": 8}, {"key": "1:7", "glyph": "ﱣ", "text": "ٱلضَّآلِّينَ", "n": 9}, {"key": "1:7", "glyph": "ﱤ", "text": "٧"}]], "headings": [{"before": 0, "text": "الفاتحة", "kind": "surah"}]}};
