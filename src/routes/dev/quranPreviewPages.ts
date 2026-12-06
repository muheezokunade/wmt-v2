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
