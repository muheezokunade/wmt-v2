// Quran structural metadata © 2008–2009 Tanzil Project (CC BY).
// https://tanzil.net/docs/quran_metadata
const chapters = [
  ["Al-Faatiha", 0, 7],
  ["Al-Baqara", 7, 286],
  ["Aal-i-Imraan", 293, 200],
  ["An-Nisaa", 493, 176],
  ["Al-Maaida", 669, 120],
  ["Al-An'aam", 789, 165],
  ["Al-A'raaf", 954, 206],
  ["Al-Anfaal", 1160, 75],
  ["At-Tawba", 1235, 129],
  ["Yunus", 1364, 109],
  ["Hud", 1473, 123],
  ["Yusuf", 1596, 111],
  ["Ar-Ra'd", 1707, 43],
  ["Ibrahim", 1750, 52],
  ["Al-Hijr", 1802, 99],
  ["An-Nahl", 1901, 128],
  ["Al-Israa", 2029, 111],
  ["Al-Kahf", 2140, 110],
  ["Maryam", 2250, 98],
  ["Taa-Haa", 2348, 135],
  ["Al-Anbiyaa", 2483, 112],
  ["Al-Hajj", 2595, 78],
  ["Al-Muminoon", 2673, 118],
  ["An-Noor", 2791, 64],
  ["Al-Furqaan", 2855, 77],
  ["Ash-Shu'araa", 2932, 227],
  ["An-Naml", 3159, 93],
  ["Al-Qasas", 3252, 88],
  ["Al-Ankaboot", 3340, 69],
  ["Ar-Room", 3409, 60],
  ["Luqman", 3469, 34],
  ["As-Sajda", 3503, 30],
  ["Al-Ahzaab", 3533, 73],
  ["Saba", 3606, 54],
  ["Faatir", 3660, 45],
  ["Yaseen", 3705, 83],
  ["As-Saaffaat", 3788, 182],
  ["Saad", 3970, 88],
  ["Az-Zumar", 4058, 75],
  ["Al-Ghaafir", 4133, 85],
  ["Fussilat", 4218, 54],
  ["Ash-Shura", 4272, 53],
  ["Az-Zukhruf", 4325, 89],
  ["Ad-Dukhaan", 4414, 59],
  ["Al-Jaathiya", 4473, 37],
  ["Al-Ahqaf", 4510, 35],
  ["Muhammad", 4545, 38],
  ["Al-Fath", 4583, 29],
  ["Al-Hujuraat", 4612, 18],
  ["Qaaf", 4630, 45],
  ["Adh-Dhaariyat", 4675, 60],
  ["At-Tur", 4735, 49],
  ["An-Najm", 4784, 62],
  ["Al-Qamar", 4846, 55],
  ["Ar-Rahmaan", 4901, 78],
  ["Al-Waaqia", 4979, 96],
  ["Al-Hadid", 5075, 29],
  ["Al-Mujaadila", 5104, 22],
  ["Al-Hashr", 5126, 24],
  ["Al-Mumtahana", 5150, 13],
  ["As-Saff", 5163, 14],
  ["Al-Jumu'a", 5177, 11],
  ["Al-Munaafiqoon", 5188, 11],
  ["At-Taghaabun", 5199, 18],
  ["At-Talaaq", 5217, 12],
  ["At-Tahrim", 5229, 12],
  ["Al-Mulk", 5241, 30],
  ["Al-Qalam", 5271, 52],
  ["Al-Haaqqa", 5323, 52],
  ["Al-Ma'aarij", 5375, 44],
  ["Nooh", 5419, 28],
  ["Al-Jinn", 5447, 28],
  ["Al-Muzzammil", 5475, 20],
  ["Al-Muddaththir", 5495, 56],
  ["Al-Qiyaama", 5551, 40],
  ["Al-Insaan", 5591, 31],
  ["Al-Mursalaat", 5622, 50],
  ["An-Naba", 5672, 40],
  ["An-Naazi'aat", 5712, 46],
  ["Abasa", 5758, 42],
  ["At-Takwir", 5800, 29],
  ["Al-Infitaar", 5829, 19],
  ["Al-Mutaffifin", 5848, 36],
  ["Al-Inshiqaaq", 5884, 25],
  ["Al-Burooj", 5909, 22],
  ["At-Taariq", 5931, 17],
  ["Al-A'laa", 5948, 19],
  ["Al-Ghaashiya", 5967, 26],
  ["Al-Fajr", 5993, 30],
  ["Al-Balad", 6023, 20],
  ["Ash-Shams", 6043, 15],
  ["Al-Lail", 6058, 21],
  ["Ad-Dhuhaa", 6079, 11],
  ["Ash-Sharh", 6090, 8],
  ["At-Tin", 6098, 8],
  ["Al-Alaq", 6106, 19],
  ["Al-Qadr", 6125, 5],
  ["Al-Bayyina", 6130, 8],
  ["Az-Zalzala", 6138, 8],
  ["Al-Aadiyaat", 6146, 11],
  ["Al-Qaari'a", 6157, 11],
  ["At-Takaathur", 6168, 8],
  ["Al-Asr", 6176, 3],
  ["Al-Humaza", 6179, 9],
  ["Al-Fil", 6188, 5],
  ["Quraish", 6193, 4],
  ["Al-Maa'un", 6197, 7],
  ["Al-Kawthar", 6204, 3],
  ["Al-Kaafiroon", 6207, 6],
  ["An-Nasr", 6213, 3],
  ["Al-Masad", 6216, 5],
  ["Al-Ikhlaas", 6221, 4],
  ["Al-Falaq", 6225, 5],
  ["An-Naas", 6230, 6],
] as const;

export const juzStarts = [
  1, 149, 260, 386, 517, 641, 751, 900, 1042, 1201,
  1328, 1479, 1649, 1803, 2030, 2215, 2484, 2674, 2876, 3215,
  3386, 3564, 3733, 4090, 4265, 4511, 4706, 5105, 5242, 5673,
] as const;

export function mushafAyah(surah: number, verse: number) {
  const chapter = chapters[surah - 1];
  if (!chapter || verse < 1 || verse > chapter[2] || !Number.isInteger(verse)) return null;
  const [name, start, total] = chapter;
  return { name, total, ordinal: start + verse };
}

export function focusAyahDetails(key: string) {
  const [surah, verse] = key.split(':').map(Number) as [number, number];
  const ayah = mushafAyah(surah, verse);
  if (!ayah) return null;
  const { name, total, ordinal } = ayah;
  const nextJuz = juzStarts.findIndex((juz) => juz > ordinal);
  return {
    name, verse, total, surahLeft: total - verse,
    juz: nextJuz === -1 ? 30 : nextJuz,
    juzLeft: (nextJuz === -1 ? 6237 : juzStarts[nextJuz]!) - ordinal - 1,
  };
}

/** FOCUS-NIGHT: ayah number (1 to 6236, as the database stores it) to "surah:ayah" and its surah's name. */
export function ayahAtOrdinal(n: number): { key: string; surah: number; verse: number; name: string; total: number } | null {
  if (!Number.isInteger(n) || n < 1 || n > 6236) return null;
  let surah = chapters.length;
  while (surah > 1 && chapters[surah - 1]![1] >= n) surah -= 1;
  const [name, start, total] = chapters[surah - 1]!;
  return { key: `${surah}:${n - start}`, surah, verse: n - start, name, total };
}
