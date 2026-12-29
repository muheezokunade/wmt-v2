import { useParams, useSearchParams } from 'react-router-dom';
import { knownSurah } from '../../lib/knowASurah';
import type { readerContent } from '../../lib/quranReader';
import { KnowASurah, KnowASurahList, PractiseList, PractiseQuiz, ReturnQuiz } from '../quran/KnowASurah';
import { practiseItems } from '../../lib/practise';
import { ReportSendContext } from '../quran/ReportQuestion';
import { FamilyGamePage } from '../quran/FamilyGame';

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

/** QUESTION-REPORT: the sheet sends nothing here. ?already shows the one-open-report answer. */
export function Component() {
  const [q0] = useSearchParams();
  const reply = q0.has('already') ? 'already' as const : 'sent' as const;
  return <ReportSendContext.Provider value={async () => reply}><Page /></ReportSendContext.Provider>;
}

function Page() {
  const { surah } = useParams();
  const [q] = useSearchParams();
  // KNOW-AGAIN: /dev/know?again shows the list's line; /dev/know/again, three made-up questions coming back.
  // TRIVIA-PRACTICE: /dev/know/practise, the choice; /dev/know/practise-all or practise-103, the questions (seeded order).
  // FAMILY-GAME: /dev/know/family, the night from set-up to the end (seeded order).
  if (surah === 'family') { let seed = 11; return <FamilyGamePage load={load} random={() => ((seed = (seed * 9301 + 49297) % 233280) / 233280)} />; }
  if (surah === 'practise') return <PractiseList />;
  if (surah?.startsWith('practise-')) {
    let seed = 7;
    const items = practiseItems(surah.slice('practise-'.length), () => ((seed = (seed * 9301 + 49297) % 233280) / 233280));
    return <PractiseQuiz items={items} title={surah === 'practise-all' ? 'All the surahs' : items[0]?.entry.name ?? ''} load={load} />;
  }
  // /dev/know/again?none: nothing due today.
  if (surah === 'again' && q.has('none')) return <ReturnQuiz items={[]} load={load} />;
  if (surah === 'again') {
    const items = [[103, 0], [108, 3], [112, 1]].map(([s, i]) => ({ entry: knownSurah(s!)!, q: knownSurah(s!)!.questions[i!]!, key: '' }));
    return <ReturnQuiz items={items} load={load} />;
  }
  const entry = surah ? knownSurah(Number(surah)) : null;
  return entry ? <KnowASurah key={entry.surah} entry={entry} load={load} /> : <KnowASurahList again={q.has('again') ? 3 : 0} />;
}
