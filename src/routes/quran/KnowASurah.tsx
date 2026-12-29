import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, LoadError, SubHeader } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { useAuth } from '../../lib/auth';
import { choicesFor, knowSurahEnabled, shownSurahs, surahPages, type KnownSurah, type SurahQuestion } from '../../lib/knowASurah';
import { notLoaded } from '../../lib/loaded';
import { myReturns, recordAnswers, surahReturnsKey, todaysReturns, type ReturnItem } from '../../lib/knowAgain';
import { practiseItems, scoreWords, sendAnswers, type PractiseAnswer, type PractiseItem } from '../../lib/practise';
import { triviaEnabled } from '../../lib/triviaSwitch';
import { useWithdrawnQuestions } from '../../lib/questionReports';
import { familyGameEnabled } from '../../lib/familyGame';
import { useQuranLanguage, type QuranLanguage } from '../../lib/quranAyah';
import { readerContent, type MushafPage, type MushafVerse } from '../../lib/quranReader';
import { mushafNumber } from '../../lib/surahNames';
import { mushafPageQuery } from './readerQueries';
import './Reader.module.css';
import './quranFont.css';
import { ReportQuestion } from './ReportQuestion';
import s from './KnowASurah.module.css';

const HOME = '/grow/quran/know';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const Tick = () => <svg className={s.sign} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const Cross = () => <svg className={s.sign} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>;

/** A translation as plain words: the Worker's text can carry footnote marks and entities. */
function plainText(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,sup').forEach((node) => node.remove());
  return doc.body.textContent ?? '';
}

/** The surah's ayaat from the Worker (the reader's own pages, so they're shared with it and kept offline the same way). */
export function useAyaatOf(entries: KnownSurah[], language: QuranLanguage, load: typeof readerContent) {
  const source = load === readerContent ? 'member' : 'preview';
  const pages = [...new Set(entries.flatMap(surahPages))];
  const reads = useQueries({ queries: pages.map((page) => mushafPageQuery(load, source, page, language)) });
  const bySurah = new Map<number, Map<number, MushafVerse>>(entries.map((e) => [e.surah, new Map()]));
  for (const read of reads) {
    for (const verse of (read.data as MushafPage | undefined)?.verses ?? []) {
      const [surah, ayah] = verse.key.split(':').map(Number);
      if (surah && ayah) bySurah.get(surah)?.set(ayah, verse);
    }
  }
  return { reads, bySurah };
}
function useSurahAyaat(entry: KnownSurah, language: QuranLanguage, load: typeof readerContent) {
  const { reads, bySurah } = useAyaatOf([entry], language, load);
  return { reads, verses: bySurah.get(entry.surah) ?? new Map<number, MushafVerse>() };
}
type SurahReads = ReturnType<typeof useSurahAyaat>['reads'];

export function Ayah({ number, verse, explanation }: { number: number; verse?: MushafVerse; explanation: string }) {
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

export function About({ entry }: { entry: KnownSurah }) {
  return <section className={s.about} aria-labelledby="know-about">
    <h2 id="know-about" className={s.heading}>About this surah</h2>
    <p>{entry.about}</p>
    <p className={s.source}>{entry.source}</p>
  </section>;
}

type Answered = { picked: string; right: boolean };

function Question({ entry, q, index, total, choices, answered, verses, reads, onPick, onNext, named }: {
  entry: KnownSurah; q: SurahQuestion; index: number; total: number; choices: string[]; answered: Answered | null;
  verses: Map<number, MushafVerse>; reads: SurahReads; onPick: (choice: string) => void; onNext: () => void;
  /** KNOW-AGAIN: questions from several surahs, so each says which one it's about. */
  named?: boolean;
}) {
  const failed = reads.some(notLoaded);
  return <section className={s.question} aria-labelledby="know-question">
    <p className={s.count}>{named ? `${entry.name} · ` : ''}Question {index + 1} of {total}</p>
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
      {/* QUESTION-REPORT: on every answered question. */}
      <ReportQuestion surah={entry.surah} q={q} />
      <Button block className={s.button} onClick={onNext}>{index + 1 < total ? 'Next question' : 'See how you did'}</Button>
    </div>}
  </section>;
}

/** After the score: each question they missed, its right answer, and a tap that opens its ayah (or the introduction). */
function Missed({ entry, verses, missed, heading = 'Look at these again' }: { entry: KnownSurah; verses: Map<number, MushafVerse>; missed: SurahQuestion[]; heading?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  return <section aria-labelledby={`know-again-${entry.surah}`}>
    <h3 id={`know-again-${entry.surah}`} className={s.heading}>{heading}</h3>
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

export function KnowASurah({ entry, load = readerContent, language = 'en', onFinished }: {
  entry: KnownSurah; load?: typeof readerContent; language?: QuranLanguage;
  /** KNOW-AGAIN: every answer, when the last question is done (the questions come back after 1, 3, 7 and 30 days). */
  onFinished?: (answers: Array<{ q: SurahQuestion; right: boolean }>) => void;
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
        onNext={() => {
          if (index + 1 < total) setIndex(index + 1);
          else { setStep('done'); onFinished?.(entry.questions.map((q, i) => ({ q, right: Boolean(answers[i]?.right) }))); }
          top();
        }} />}
      {step === 'done' && <section className={s.done} aria-labelledby="know-done">
        <h2 id="know-done" className={s.questionText}>{right === total ? `You got all ${total}. Maa shaa Allaah.` : `You got ${right} of ${total}.`}</h2>
        {right < total && <Missed entry={entry} verses={verses} missed={entry.questions.filter((_, i) => !answers[i]?.right)} />}
        <Button block className={s.button} onClick={() => { setAnswers([]); setIndex(0); setStep('learn'); top(); }}>Go through it again</Button>
        <ButtonLink block variant="secondary" className={`${s.button} ${s.soft}`} to={HOME}>Back to Know a surah</ButtonLink>
      </section>}
    </main>
  </>;
}

/** KNOW-AGAIN: today's questions that come back, one after another, each wrong one opening its ayah as in a surah's quiz. */
export function ReturnQuiz({ items, load = readerContent, language = 'en', onFinished }: {
  items: ReturnItem[]; load?: typeof readerContent; language?: QuranLanguage;
  onFinished?: (answers: Array<{ item: ReturnItem; right: boolean }>) => void;
}) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const [order] = useState(() => items.map((it) => choicesFor(it.q)));
  const [done, setDone] = useState(false);
  const { reads, bySurah } = useAyaatOf([...new Map(items.map((it) => [it.entry.surah, it.entry])).values()], language, load);
  const total = items.length, item = items[index];
  const right = answers.filter((a) => a?.right).length;
  return <>
    <SubHeader title="Look at these again" subline="Know a surah" backTo={HOME} />
    <main className={s.page}>
      {!done && item && <Question key={index} entry={item.entry} q={item.q} index={index} total={total} choices={order[index]!}
        answered={answers[index] ?? null} verses={bySurah.get(item.entry.surah) ?? new Map()} reads={reads} named
        onPick={(choice) => setAnswers((a) => [...a.slice(0, index), { picked: choice, right: choice === item.q.answer }])}
        onNext={() => {
          if (index + 1 < total) setIndex(index + 1);
          else { setDone(true); onFinished?.(items.map((it, i) => ({ item: it, right: Boolean(answers[i]?.right) }))); }
          window.scrollTo?.({ top: 0 });
        }} />}
      {(done || !item) && <section className={s.done} aria-labelledby="know-again-done">
        {/* TRIVIA-PRACTICE: finishing is trying them, whatever the score; five is the most, not a target. */}
        {/* With none right, no count (Reviewer #830 07:47): each wrong one goes back to 1 day, so they come back tomorrow. */}
        <h2 id="know-again-done" className={s.questionText}>{triviaEnabled
          ? (!total ? 'Nothing to go over today.' : right ? `Done for today. ${scoreWords(right, total)}.` : 'Done for today.')
          : (total ? 'That’s all for today.' : 'Nothing to look at again today.')}</h2>
        <p className={s.intro}>{triviaEnabled && total > 0 && right === 0 ? 'These come back tomorrow.' : 'Questions come back after 1, 3, 7 and 30 days.'}</p>
        {triviaEnabled && <ButtonLink block className={s.button} to={`${HOME}/practise`}>Practise</ButtonLink>}
        <ButtonLink block variant="secondary" className={`${s.button} ${s.soft}`} to={HOME}>Back to Know a surah</ButtonLink>
      </section>}
    </main>
  </>;
}

export function KnowASurahList({ again = 0 }: { again?: number }) {
  const list = shownSurahs();
  return <>
    <SubHeader title="Know a surah" backTo="/grow/quran" />
    <main className={s.page}>
      <p className={s.intro}>Short surahs: what each ayah means, then a few questions.</p>
      {/* KNOW-AGAIN: one quiet row in the page's own shade; the surahs below stay the main thing. */}
      {again > 0 && <Link className={`${s.cardRow} ${s.againRow}`} to={`${HOME}/again`}>
        <span className={s.cardTitle}>{plural(again, 'question', 'questions')} to look at again</span><ChevronIcon />
      </Link>}
      {/* TRIVIA-PRACTICE: practise alone, without the reading first. */}
      {triviaEnabled && <Link className={`${s.cardRow} ${s.againRow}`} to={`${HOME}/practise`}>
        <span><span className={s.cardTitle}>Practise</span><span className={s.cardSub}>The questions on their own, any time</span></span><ChevronIcon />
      </Link>}
      {/* FAMILY-GAME: one phone, read out loud. */}
      {import.meta.env.VITE_FAMILY_GAME === 'true' && familyGameEnabled && <Link className={`${s.cardRow} ${s.againRow}`} to={`${HOME}/family`}>
        <span><span className={s.cardTitle}>Family Qur&apos;an night</span><span className={s.cardSub}>Learn a surah together, then play. One phone</span></span><ChevronIcon />
      </Link>}
      {/* Shades, not lines, in the Qur'an pages: one soft card a surah. */}
      <ul className={s.cards}>
        {list.map((entry) => <li key={entry.surah}><Link className={s.cardRow} to={`${HOME}/${entry.surah}`}>
          <span><span className={s.cardTitle}>{entry.name}</span>
            <span className={s.cardSub}>{plural(entry.explanations.length, 'ayah', 'ayaat') + ' · ' + plural(entry.questions.length, 'question', 'questions')}</span></span>
          <ChevronIcon />
        </Link></li>)}
      </ul>
    </main>
  </>;
}

/** TRIVIA-PRACTICE: which questions to practise: every surah mixed, or one. */
export function PractiseList() {
  const list = shownSurahs();
  return <>
    <SubHeader title="Practise" subline="Know a surah" backTo={HOME} />
    <main className={s.page}>
      <p className={s.intro}>The questions on their own. A wrong answer opens its ayah.</p>
      <ul className={s.cards}>
        <li><Link className={s.cardRow} to={`${HOME}/practise-all`}>
          <span><span className={s.cardTitle}>All the surahs</span><span className={s.cardSub}>{plural(list.reduce((n, e) => n + e.questions.length, 0), 'question', 'questions')}, mixed</span></span><ChevronIcon />
        </Link></li>
        {list.map((entry) => <li key={entry.surah}><Link className={s.cardRow} to={`${HOME}/practise-${entry.surah}`}>
          <span><span className={s.cardTitle}>{entry.name}</span><span className={s.cardSub}>{plural(entry.questions.length, 'question', 'questions')}</span></span><ChevronIcon />
        </Link></li>)}
      </ul>
    </main>
  </>;
}

/**
 * TRIVIA-PRACTICE: the questions one after another, each wrong one opening its ayah as in a surah's quiz. At the end, "6 of
 * 8 right" and the ones missed. Every answer is sent as it's given up to the end, and again when they leave halfway.
 */
export function PractiseQuiz({ items, title, load = readerContent, language = 'en', onAnswers }: {
  items: PractiseItem[]; title: string; load?: typeof readerContent; language?: QuranLanguage;
  onAnswers?: (answers: PractiseAnswer[]) => void;
}) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const [order] = useState(() => items.map((it) => choicesFor(it.q)));
  const [done, setDone] = useState(false);
  const sent = useRef(0);
  const latest = useRef<Answered[]>([]);
  latest.current = answers;
  const { reads, bySurah } = useAyaatOf([...new Map(items.map((it) => [it.entry.surah, it.entry])).values()], language, load);
  const flush = (list: Answered[]) => {
    const fresh = list.slice(sent.current).map((a, i) => ({ surah: items[sent.current + i]!.entry.surah, question: items[sent.current + i]!.q.question, right: Boolean(a?.right) }));
    sent.current = list.length;
    if (fresh.length) onAnswers?.(fresh);
  };
  // Leaving halfway: what they answered still counts.
  useEffect(() => () => flush(latest.current), []); // eslint-disable-line react-hooks/exhaustive-deps
  const total = items.length, item = items[index];
  const right = answers.filter((a) => a?.right).length;
  const missed = items.filter((_, i) => answers[i] && !answers[i]!.right);
  const missedBySurah = [...new Map(missed.map((it) => [it.entry.surah, it.entry])).values()];
  return <>
    <SubHeader title="Practise" subline={title} backTo={`${HOME}/practise`} />
    <main className={s.page}>
      {!done && item && <Question key={index} entry={item.entry} q={item.q} index={index} total={total} choices={order[index]!}
        answered={answers[index] ?? null} verses={bySurah.get(item.entry.surah) ?? new Map()} reads={reads} named={title === 'All the surahs'}
        onPick={(choice) => setAnswers((a) => [...a.slice(0, index), { picked: choice, right: choice === item.q.answer }])}
        onNext={() => {
          if (index + 1 < total) setIndex(index + 1);
          else { setDone(true); flush(answers); }
          window.scrollTo?.({ top: 0 });
        }} />}
      {done && <section className={s.done} aria-labelledby="practise-done">
        {/* c840, 6: with none right, no count, as in Today's five. */}
        <h2 id="practise-done" className={s.questionText}>{right ? scoreWords(right, total) : 'Done.'}</h2>
        {missed.length > 0 && <p className={s.intro}>{right ? 'The ones you missed come back tomorrow.' : 'These come back tomorrow.'}</p>}
        {/* Mixed surahs: each surah's missed ones under its own name. */}
        {missedBySurah.map((entry) => <Missed key={entry.surah} entry={entry} verses={bySurah.get(entry.surah) ?? new Map()}
          heading={missedBySurah.length > 1 || title === 'All the surahs' ? entry.name : undefined}
          missed={missed.filter((it) => it.entry.surah === entry.surah).map((it) => it.q)} />)}
        <ButtonLink block variant="secondary" className={`${s.button} ${s.soft}`} to={`${HOME}/practise`}>Practise again</ButtonLink>
      </section>}
    </main>
  </>;
}

function useTodaysReturns(space: string, user?: string) {
  return useQuery({
    queryKey: [...surahReturnsKey(space, user), 'today'], enabled: knowSurahEnabled && Boolean(user), retry: false,
    queryFn: async () => todaysReturns(await myReturns(space)),
  });
}

// FAMILY-GAME: its own chunk, folded out unless both switches are on.
const familyOn = import.meta.env.VITE_FAMILY_GAME === 'true' && familyGameEnabled;
const FamilyGame = familyOn ? lazy(() => import('./FamilyGame').then((m) => ({ default: m.FamilyGamePage }))) : null;

export function Component() {
  const { surah } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const language = useQuranLanguage(space, user);
  const cache = useQueryClient();
  const returns = useTodaysReturns(space, user);
  const refresh = () => void cache.invalidateQueries({ queryKey: surahReturnsKey(space, user) });
  // TRIVIA-PRACTICE: practice answers that didn't reach us last time go again.
  useEffect(() => { if (triviaEnabled && user) void sendAnswers(space, user, []).catch(() => undefined); }, [space, user]);
  // QUESTION-REPORT: leave out what an admin has withdrawn, everywhere below.
  useWithdrawnQuestions(space, knowSurahEnabled && Boolean(user));
  if (!knowSurahEnabled) return <Navigate to="/grow/quran" replace />;
  if (!surah) return <KnowASurahList again={returns.data?.length ?? 0} />;
  if (triviaEnabled && surah === 'practise') return <PractiseList />;
  if (triviaEnabled && surah.startsWith('practise-')) {
    const which = surah.slice('practise-'.length);
    const items = practiseItems(which);
    if (!items.length) return <Navigate to={`${HOME}/practise`} replace />;
    return <PractiseQuiz key={surah} items={items} title={which === 'all' ? 'All the surahs' : items[0]!.entry.name} language={language.data ?? 'en'}
      onAnswers={(list) => { if (user) void sendAnswers(space, user, list).then(refresh, () => undefined); }} />;
  }
  if (FamilyGame && surah === 'family') return <Suspense fallback={<p role="status" className={s.intro}>Getting the game…</p>}><FamilyGame language={language.data ?? 'en'} /></Suspense>;
  if (surah === 'again') {
    if (!returns.data) return <><SubHeader title="Look at these again" backTo={HOME} /><main className={s.page}>
      {notLoaded(returns) ? <LoadError what="your questions" reads={[returns]} /> : <p role="status">Getting your questions…</p>}</main></>;
    return <ReturnQuiz key={returns.dataUpdatedAt} items={returns.data} language={language.data ?? 'en'} onFinished={(answers) => {
      // One call for each surah, in the background; private, and nothing counts for anything else.
      const bySurah = new Map<number, Array<{ q: SurahQuestion; right: boolean }>>();
      for (const { item, right } of answers) bySurah.set(item.entry.surah, [...(bySurah.get(item.entry.surah) ?? []), { q: item.q, right }]);
      void Promise.allSettled([...bySurah].map(([n, list]) => recordAnswers(space, n, list))).then(refresh);
    }} />;
  }
  const entry = shownSurahs().find((item) => String(item.surah) === surah);
  if (!entry) return <Navigate to={HOME} replace />;
  return <KnowASurah key={entry.surah} entry={entry} language={language.data ?? 'en'}
    onFinished={(answers) => { if (user) void recordAnswers(space, entry.surah, answers).then(refresh, () => undefined); }} />;
}
