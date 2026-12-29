import { useState } from 'react';
import { SubHeader } from '../../components/ui';
import { knownSurah } from '../../lib/knowASurah';
import { ReportList, type Withdrawn } from '../admin/QuestionReports';
import type { ShownReport } from '../../lib/questionReports';
import s from '../admin/Admin.module.css';

// /dev/admin-questions (QUESTION-REPORT): made-up reports on the file's own questions; changes stay on this page.
const asr = knownSurah(103)!, kawthar = knownSurah(108)!;
const SAMPLE: ShownReport[] = [
  { surah: 103, question: 'a000000000000001', reports: 3, answer: 2, unclear: 1, other: 0, words: asr.questions[1]!, surahName: asr.name,
    notes: ['I think two of the choices could both be right.', 'Sample note: my teacher explained it differently.'], first_at: '2027-01-04T18:10:00Z', last_at: '2027-01-05T20:42:00Z' },
  { surah: 108, question: 'a000000000000002', reports: 1, answer: 0, unclear: 0, other: 1, words: kawthar.questions[2]!, surahName: kawthar.name,
    notes: [], first_at: '2027-01-05T07:30:00Z', last_at: '2027-01-05T07:30:00Z' },
];

export function Component() {
  const [list, setList] = useState(SAMPLE);
  // c840, 1: two reports about a question since reworded.
  const [gone, setGone] = useState({ keys: ['a000000000000009'], reports: 2 });
  const [withdrawn, setWithdrawn] = useState<Withdrawn[]>([{ key: 'a000000000000003', surah: 112, q: knownSurah(112)!.questions[0]! }]);
  return <>
    <SubHeader title="Questions reported" subline="What members said about Know a surah questions" backTo="/you" />
    <div className={`${s.body} ${s.wide}`}>
      <ReportList list={list} withdrawn={withdrawn} busy={null} gone={gone} onClearGone={() => setGone({ keys: [], reports: 0 })}
        onLooked={(r) => setList((l) => l.filter((x) => x !== r))}
        onWithdraw={(r) => { setList((l) => l.filter((x) => x !== r)); setWithdrawn((w) => [...w, { key: r.question, surah: r.surah, q: r.words }]); }}
        onBringBack={(w) => setWithdrawn((all) => all.filter((x) => x !== w))} />
    </div>
  </>;
}
