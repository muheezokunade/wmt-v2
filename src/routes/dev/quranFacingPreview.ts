import type { MushafPage } from '../../lib/quranReader';

// Medina page 2, using Quran.com's public API text and printed line positions.
export const previewFacingPage: MushafPage = {
  page: 2,
  juz: 1,
  verses: [
    { key: "2:1", text: " الٓمٓ", audio: null },
    { key: "2:2", text: "ذَٰلِكَ ٱلْكِتَـٰبُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِّلْمُتَّقِينَ", audio: null },
    { key: "2:3", text: "ٱلَّذِينَ يُؤْمِنُونَ بِٱلْغَيْبِ وَيُقِيمُونَ ٱلصَّلَوٰةَ وَمِمَّا رَزَقْنَـٰهُمْ يُنفِقُونَ", audio: null },
    { key: "2:4", text: "وَٱلَّذِينَ يُؤْمِنُونَ بِمَآ أُنزِلَ إِلَيْكَ وَمَآ أُنزِلَ مِن قَبْلِكَ وَبِٱلْـَٔاخِرَةِ هُمْ يُوقِنُونَ", audio: null },
    { key: "2:5", text: "أُو۟لَـٰٓئِكَ عَلَىٰ هُدًى مِّن رَّبِّهِمْ ۖ وَأُو۟لَـٰٓئِكَ هُمُ ٱلْمُفْلِحُونَ", audio: null },
  ],
  headings: [
    { before: 0, text: 'البقرة', kind: 'surah' },
    { before: 0, text: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ', kind: 'bismillah' },
  ],
  surahs: [{ key: '2:1', name: 'البقرة', bismillah: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ' }],
  lines: [
    [
      { key: "2:1", glyph: "ﱁ", text: "الٓمٓ", n: 1 },
      { key: "2:1", glyph: "ﱂ", text: "١" },
      { key: "2:2", glyph: "ﱃ", text: "ذَٰلِكَ", n: 1 },
      { key: "2:2", glyph: "ﱄ", text: "ٱلۡكِتَٰبُ", n: 2 },
      { key: "2:2", glyph: "ﱅ", text: "لَا", n: 3 },
      { key: "2:2", glyph: "ﱆﱇ", text: "رَيۡبَۛ", n: 4 },
      { key: "2:2", glyph: "ﱈﱉ", text: "فِيهِۛ", n: 5 },
      { key: "2:2", glyph: "ﱊ", text: "هُدٗى", n: 6 },
    ],
    [
      { key: "2:2", glyph: "ﱋ", text: "لِّلۡمُتَّقِينَ", n: 7 },
      { key: "2:2", glyph: "ﱌ", text: "٢" },
      { key: "2:3", glyph: "ﱍ", text: "ٱلَّذِينَ", n: 1 },
      { key: "2:3", glyph: "ﱎ", text: "يُؤۡمِنُونَ", n: 2 },
      { key: "2:3", glyph: "ﱏ", text: "بِٱلۡغَيۡبِ", n: 3 },
      { key: "2:3", glyph: "ﱐ", text: "وَيُقِيمُونَ", n: 4 },
      { key: "2:3", glyph: "ﱑ", text: "ٱلصَّلَوٰةَ", n: 5 },
    ],
    [
      { key: "2:3", glyph: "ﱒ", text: "وَمِمَّا", n: 6 },
      { key: "2:3", glyph: "ﱓ", text: "رَزَقۡنَٰهُمۡ", n: 7 },
      { key: "2:3", glyph: "ﱔ", text: "يُنفِقُونَ", n: 8 },
      { key: "2:3", glyph: "ﱕ", text: "٣" },
      { key: "2:4", glyph: "ﱖ", text: "وَٱلَّذِينَ", n: 1 },
      { key: "2:4", glyph: "ﱗ", text: "يُؤۡمِنُونَ", n: 2 },
      { key: "2:4", glyph: "ﱘ", text: "بِمَآ", n: 3 },
      { key: "2:4", glyph: "ﱙ", text: "أُنزِلَ", n: 4 },
    ],
    [
      { key: "2:4", glyph: "ﱚ", text: "إِلَيۡكَ", n: 5 },
      { key: "2:4", glyph: "ﱛ", text: "وَمَآ", n: 6 },
      { key: "2:4", glyph: "ﱜ", text: "أُنزِلَ", n: 7 },
      { key: "2:4", glyph: "ﱝ", text: "مِن", n: 8 },
      { key: "2:4", glyph: "ﱞ", text: "قَبۡلِكَ", n: 9 },
      { key: "2:4", glyph: "ﱟ", text: "وَبِٱلۡأٓخِرَةِ", n: 10 },
      { key: "2:4", glyph: "ﱠ", text: "هُمۡ", n: 11 },
      { key: "2:4", glyph: "ﱡ", text: "يُوقِنُونَ", n: 12 },
      { key: "2:4", glyph: "ﱢ", text: "٤" },
    ],
    [
      { key: "2:5", glyph: "ﱣ", text: "أُوْلَٰٓئِكَ", n: 1 },
      { key: "2:5", glyph: "ﱤ", text: "عَلَىٰ", n: 2 },
      { key: "2:5", glyph: "ﱥ", text: "هُدٗى", n: 3 },
      { key: "2:5", glyph: "ﱦ", text: "مِّن", n: 4 },
      { key: "2:5", glyph: "ﱧﱨ", text: "رَّبِّهِمۡۖ", n: 5 },
      { key: "2:5", glyph: "ﱩ", text: "وَأُوْلَٰٓئِكَ", n: 6 },
    ],
    [
      { key: "2:5", glyph: "ﱪ", text: "هُمُ", n: 7 },
      { key: "2:5", glyph: "ﱫ", text: "ٱلۡمُفۡلِحُونَ", n: 8 },
      { key: "2:5", glyph: "ﱬ", text: "٥" },
    ],
  ],
};
