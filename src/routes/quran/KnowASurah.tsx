import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, LoadError, Row, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { choicesFor, knowSurahEnabled, shownSurahs, surahPages, type KnownSurah, type SurahQuestion } from '../../lib/knowASurah';
import { notLoaded } from '../../lib/loaded';
import { useQuranLanguage, type QuranLanguage } from '../../lib/quranAyah';
import { readerContent, type MushafPage, type MushafVerse } from '../../lib/quranReader';
import { mushafNumber } from '../../lib/surahNames';
import { mushafPageQuery } from './readerQueries';
import './Reader.module.css';
import './quranFont.css';
import s from './KnowASurah.module.css';

const HOME = '/grow/quran/know';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const Tick = () => <svg className={s.sign} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Cross = () => <svg className={s.sign} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>;

/** A translation as plain words: the Worker's text can carry footnote marks and entities. */
function plainText(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,sup').forEach((node) => node.remove());
  return doc.body.textContent ?? '';
}

/** The surah's ayaat from the Worker (the reader's own pages, so they're shared with it and kept offline the same way). */
function useSurahAyaat(entry: KnownSurah, language: QuranLanguage, load: typeof readerContent) {
  const source = load === readerContent ? 'member' : 'preview';
  const reads = useQueries({ queries: surahPages(entry).map((page) => mushafPageQuery(load, source, page, language)) });
  const verses = new Map<number, MushafVerse>();
  for (const read of reads) {
    for (const verse of (read.data as MushafPage | undefined)?.verses ?? []) {
      const [surah, ayah] = verse.key.split(':').map(Number);
      if (surah === entry.surah && ayah) verses.set(ayah, verse);
    }
  }
  return { reads, verses };
}
type SurahReads = ReturnType<typeof useSurahAyaat>['reads'];

function Ayah({ number, verse, explanation }: { number: number; verse?: MushafVerse; explanation: string }) {
  return <li className={s.ayah}>
    <div className={s.ayahHead}>
      <span className={s.marker} aria-hidden="true">{mushafNumber(String(number))}</span>
      <span className={s.ayahLabel}>Ayah {number}</span>
    </div>
    {verse && <p className={s.arabic} lang="ar" dir="rtl" translate="no">{verse.text}</p>}
    {verse?.translation && <p className={s.translation}>{plainText(verse.translation)}</p>}
    <p className={s.explanation}>{explanation}</p>
  </li>;
}

function About({ entry }: { entry: KnownSurah }) {
  return <section className={s.about} aria-labelledby="know-about">
    <h2 id="know-about" className={s.heading}>About this surah</h2>
    <p>{entry.about}</p>
    <p className={s.source}>{entry.source}</p>
  </section>;
}

type Answered = { picked: string; right: boolean };

function Question({ entry, q, index, total, choices, answered, verses, reads, onPick, onNext }: {
  entry: KnownSurah; q: SurahQuestion; index: number; total: number; choices: string[]; answered: Answered | null;
  verses: Map<number, MushafVerse>; reads: SurahReads; onPick: (choice: string) => void; onNext: () => void;
}) {
  const failed = reads.some(notLoaded);
  return <section className={s.question} aria-labelledby="know-question">
    <p className={s.count}>Question {index + 1} of {total}</p>
    <h2 id="know-question" className={s.questionText}>{q.question}</h2>
    <div className={s.choices} role="group" aria-labelledby="know-question">
      {choices.map((choice) => {
        const state = !answered ? undefined : choice === q.answer ? 'right' : choice === answered.picked ? 'wrong' : undefined;
        return <button key={choice} type="button" className={s.choice} data-state={state} disabled={Boolean(answered)}
          aria-pressed={answered ? choice === answered.picked : undefined} onClick={() => onPick(choice)}>
          <span className={s.choiceText}>{choice}</span>
          {state === 'right' && <><Tick /><span className={s.srOnly}>, the right answer</span></>}
          {state === 'wrong' && <><Cross /><span className={s.srOnly}>, your answer, not right</span></>}
        </button>;
      })}
    </div>
    {answered && <div className={s.feedback} role="status">
      {answered.right ? <p className={s.right}><Tick />That&apos;s right.</p>
        : <p className={s.wrong}><Cross />Not quite. The answer is {q.answer}.</p>}
      {!answered.right && q.ayah !== null && failed && <LoadError strip what="the ayaat" reads={reads} />}
      {!answered.right && (q.ayah === null ? <About entry={entry} />
        : <ol className={s.list}><Ayah number={q.ayah} verse={verses.get(q.ayah)} explanation={entry.explanations[q.ayah - 1]!} /></ol>)}
      <Button block className={s.button} onClick={onNext}>{index + 1 < total ? 'Next question' : 'See how you did'}</Button>
    </div>}
  </section>;
}

/** After the score: each question they missed, its right answer, and a tap that opens its ayah (or the introduction). */
function Missed({ entry, verses, missed }: { entry: KnownSurah; verses: Map<number, MushafVerse>; missed: SurahQuestion[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return <section aria-labelledby="know-again">
    <h3 id="know-again" className={s.heading}>Look at these again</h3>
    <ul className={s.list}>
      {missed.map((q, i) => <li key={i} className={s.again}>
        <p className={s.againQuestion}>{q.question}</p>
        <p className={s.againAnswer}>{q.answer}</p>
        <button type="button" className={s.againOpen} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
          {q.ayah === null ? (open === i ? 'Hide' : 'Read about this surah') : `${open === i ? 'Hide' : 'Read'} ayah ${q.ayah}`}
        </button>
        {open === i && (q.ayah === null ? <About entry={entry} />
          : <ol className={s.list}><Ayah number={q.ayah} verse={verses.get(q.ayah)} explanation={entry.explanations[q.ayah - 1]!} /></ol>)}
      </li>)}
    </ul>
  </section>;
}

export function KnowASurah({ entry, load = readerContent, language = 'en' }: {
  entry: KnownSurah; load?: typeof readerContent; language?: QuranLanguage;
}) {
  const [step, setStep] = useState<'learn' | 'quiz' | 'done'>('learn');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const [order] = useState(() => entry.questions.map((q) => choicesFor(q)));
  const { reads, verses } = useSurahAyaat(entry, language, load);
  const total = entry.questions.length;
  const right = answers.filter((answer) => answer.right).length;
  const top = () => window.scrollTo?.({ top: 0 });

  return <>
    <SubHeader title={entry.name} subline={'Know a surah · ' + plural(entry.explanations.length, 'ayah', 'ayaat')} backTo={HOME} />
    <main className={s.page}>
      {step === 'learn' && <>
        <About entry={entry} />
        <section aria-labelledby="know-ayaat">
          <h2 id="know-ayaat" className={s.heading}>Ayah by ayah</h2>
          {reads.some(notLoaded) && <LoadError strip what="the ayaat" reads={reads} />}
          <ol className={s.list}>
            {entry.explanations.map((text, i) => <Ayah key={i} number={i + 1} verse={verses.get(i + 1)} explanation={text} />)}
          </ol>
        </section>
        <Button block className={s.button} onClick={() => { setStep('quiz'); top(); }}>Start the questions</Button>
      </>}
      {step === 'quiz' && <Question key={index} entry={entry} q={entry.questions[index]!} index={index} total={total}
        choices={order[index]!} answered={answers[index] ?? null} verses={verses} reads={reads}
        onPick={(choice) => setAnswers((done) => [...done.slice(0, index), { picked: choice, right: choice === entry.questions[index]!.answer }])}
        onNext={() => { if (index + 1 < total) setIndex(index + 1); else setStep('done'); top(); }} />}
      {step === 'done' && <section className={s.done} aria-labelledby="know-done">
        <h2 id="know-done" className={s.questionText}>{right === total ? `You got all ${total}. Maa shaa Allaah.` : `You got ${right} of ${total}.`}</h2>
        {right < total && <Missed entry={entry} verses={verses} missed={entry.questions.filter((_, i) => !answers[i]?.right)} />}
        <Button block className={s.button} onClick={() => { setAnswers([]); setIndex(0); setStep('learn'); top(); }}>Go through it again</Button>
        <ButtonLink block variant="secondary" className={`${s.button} ${s.soft}`} to={HOME}>Back to Know a surah</ButtonLink>
      </section>}
    </main>
  </>;
}

export function KnowASurahList() {
  const list = shownSurahs();
  return <>
    <SubHeader title="Know a surah" backTo="/grow/quran" />
    <main className={s.page}>
      <p className={s.intro}>Short surahs: what each ayah means, then a few questions.</p>
      <div className={s.rows}>
        {list.map((entry) => <Row key={entry.surah} title={entry.name} chevron to={`${HOME}/${entry.surah}`}
          subline={plural(entry.explanations.length, 'ayah', 'ayaat') + ' · ' + plural(entry.questions.length, 'question', 'questions')} />)}
      </div>
    </main>
  </>;
}

export function Component() {
  const { surah } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const language = useQuranLanguage(space, user);
  if (!knowSurahEnabled) return <Navigate to="/grow/quran" replace />;
  if (!surah) return <KnowASurahList />;
  const entry = shownSurahs().find((item) => String(item.surah) === surah);
  if (!entry) return <Navigate to={HOME} replace />;
  return <KnowASurah key={entry.surah} entry={entry} language={language.data ?? 'en'} />;
}
