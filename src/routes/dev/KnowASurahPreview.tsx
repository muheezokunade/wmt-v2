import { useParams, useSearchParams } from 'react-router-dom';
import { knownSurah } from '../../lib/knowASurah';
import type { readerContent } from '../../lib/quranReader';
import { KnowASurah, KnowASurahList, ReturnQuiz } from '../quran/KnowASurah';

// KNOW-A-SURAH's preview, whatever the switch: the approved words, and clearly marked stand-ins where the Worker's
// ayaat and translations go (no Qur'an text in the repo).
const load: typeof readerContent = async <T,>(path: string) => {
  const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
  const surahs = page === 601 ? [103] : page === 602 ? [108] : page === 604 ? [112] : [];
  return { page, juz: 30, verses: surahs.flatMap((surah) => (knownSurah(surah)?.explanations ?? []).map((_, i) => ({
    key: `${surah}:${i + 1}`, audio: null,
    text: `Preview: ayah ${i + 1} from the Qur'an Worker`, translation: `Preview: the translation of ayah ${i + 1} shows here.`,
  }))) } as T;
};

export function Component() {
  const { surah } = useParams();
  const [q] = useSearchParams();
  // KNOW-AGAIN: /dev/know?again shows the list's line; /dev/know/again, three made-up questions coming back.
  if (surah === 'again') {
    const items = [[103, 0], [108, 3], [112, 1]].map(([s, i]) => ({ entry: knownSurah(s!)!, q: knownSurah(s!)!.questions[i!]!, key: '' }));
    return <ReturnQuiz items={items} load={load} />;
  }
  const entry = surah ? knownSurah(Number(surah)) : null;
  return entry ? <KnowASurah key={entry.surah} entry={entry} load={load} /> : <KnowASurahList again={q.has('again') ? 3 : 0} />;
}
