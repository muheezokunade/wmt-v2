import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, SegmentedControl } from '../../components/ui';
import type { MushafVerse } from '../../lib/quranReader';
import { cueFor, wordsOf, type Result, type WatchWord } from '../../lib/hifdhTest';
import { ayahName, mushafNumber } from '../../lib/surahNames';
import './quranFont.css';
import m from './Memorise.module.css';
import s from './Quran.module.css';
import t from './HifdhTest.module.css';

/**
 * TEST YOURSELF (plan: docs/engineering/hifdh-test-plan.md), pictures first. She tests her own memorisation: the start of each
 * ayah, the rest as dots, then the whole ayah and her own "I had it" or "Not yet". Nothing listens, scores or judges.
 * Every ayah and word is the source's own text, as the reader gives it; nothing here types or explains one.
 */

/** Where a hidden word sits: about as long as the word, and nothing of the word itself (as in Memorise). */
const dots = (word: string) => ({ width: Math.min(6, Math.max(1.5, word.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').length * .5)) + 'em' });
/** The start: a portion from the revision day or from Memorise. */
export function TestStart({ portion, verses, onStart, offline = false }: {
  portion: string; verses: MushafVerse[]; onStart: (shuffled: boolean) => void;
  /** No connection, but the page is saved on this phone: the test works as usual. */
  offline?: boolean;
}) {
  const [order, setOrder] = useState('order');
  return (
    <div className={`${s.body} ${t.page}`}>
      {offline && <p className={t.told} role="status">No connection. This page is saved on this phone, so the test works.</p>}
      <section className={t.card} aria-labelledby="test-h">
        <h2 id="test-h">Test yourself on {portion}</h2>
        <p className={s.muted}>{verses.length} ayat. You see the start of each one. Say the rest aloud or in your head, then show it and mark yourself.</p>
        <SegmentedControl label="Order" options={[{ id: 'order', name: 'In order' }, { id: 'shuffled', name: 'Shuffled' }]} value={order} onChange={setOrder} />
        <Button block onClick={() => onStart(order === 'shuffled')}>Start</Button>
      </section>
      <p className={s.muted}>Only you see how it went. Nothing is shared, and nothing listens.</p>
    </div>
  );
}

/** One ayah: the cue and dots; then the whole ayah, where she can mark a word she forgot, and her own answer. */
export function TestAyah({ verses, index, total, position, marked, onMark, onAnswer, initialShown = false }: {
  verses: MushafVerse[];
  index: number;
  /** "Ayah 3 of 15". */
  position: number;
  total: number;
  marked: WatchWord[];
  onMark: (word: WatchWord) => void;
  onAnswer: (had: boolean) => void;
  initialShown?: boolean;
}) {
  const [shown, setShown] = useState(initialShown);
  const verse = verses[index]!;
  const words = wordsOf(verse);
  const cue = cueFor(verses, index);
  const isMarked = (i: number) => marked.some((w) => w.verse_key === verse.key && w.word_position === i + 1);
  const forgotten = words.map((word, i) => ({ word, i })).filter(({ i }) => isMarked(i));
  return (
    <div className={`${s.body} ${t.page}`}>
      <p className={t.count} role="status">Ayah {position} of {total} · {ayahName(verse.key)}</p>
      <section className={t.card} aria-label={ayahName(verse.key)}>
        {(cue.before || cue.surah) && !shown && (
          <p className={t.cue}>{cue.before
            ? <>The end of the ayah before: <span className={m.arabic} lang="ar" translate="no" dir="rtl">{cue.before.join(' ')}</span></>
            : <>Surah {cue.surah}</>}</p>
        )}
        <div className={t.ayah} dir="rtl">
          <span className={m.marker} aria-hidden="true">{mushafNumber(verse.key.split(':')[1]!)}</span>
          {shown ? (
            <div className={t.words}>
              {words.map((word, i) => (
                <button key={i} type="button" className={`${t.word} ${isMarked(i) ? t.marked : ''}`} aria-pressed={isMarked(i)}
                  aria-label={`Word ${i + 1}${isMarked(i) ? ', marked I forgot this word' : ''}`} onClick={() => onMark({ verse_key: verse.key, word_position: i + 1 })}>
                  <span className={m.arabic} lang="ar" translate="no">{word}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className={t.words} aria-label={cue.shown ? `The first ${cue.shown} of ${words.length} words; the rest hidden` : 'The whole ayah hidden'}>
              {words.map((word, i) => i < cue.shown
                ? <span key={i} className={m.arabic} lang="ar" translate="no">{word}</span>
                : <span key={i} className={m.hidden} style={dots(word)} />)}
            </div>
          )}
        </div>
      </section>
      {shown ? <>
        <p className={s.muted}>Tap a word you forgot. It goes on your list, Words to watch.</p>
        {forgotten.length > 0 && (
          <ul className={t.forgot} aria-label="Marked">
            {forgotten.map(({ word, i }) => <li key={i}><span className={`${m.arabic} ${t.shade}`} lang="ar" translate="no">{word}</span> I forgot this word</li>)}
          </ul>
        )}
        <div className={t.pair}>
          <Button variant="secondary" onClick={() => { setShown(false); onAnswer(false); }}>Not yet</Button>
          <Button onClick={() => { setShown(false); onAnswer(true); }}>I had it</Button>
        </div>
      </> : <Button block onClick={() => setShown(true)}>Show</Button>}
    </div>
  );
}

/** The end: her count in her own words, then the existing "How firm did it feel?" (`after`), which she answers herself. */
export function TestEnd({ results, added, after, watchTo }: { results: Result[]; added: number; after: ReactNode; watchTo: string }) {
  const had = results.filter((r) => r.had).length;
  const again = results.filter((r) => !r.had);
  return (
    <div className={`${s.body} ${t.page}`}>
      <section className={t.card} aria-labelledby="end-h">
        <h2 id="end-h">You had {had} of {results.length}.{again.length ? ` ${again.length} to go over again.` : ''}</h2>
        {again.length > 0 && <ul className={t.list}>{again.map((r) => <li key={r.key} className={t.row}>{ayahName(r.key)}</li>)}</ul>}
        {added > 0 && <p className={s.muted}>{added === 1 ? '1 word' : `${added} words`} added to <Link to={watchTo}>Words to watch</Link>.</p>}
      </section>
      <section className={t.card} aria-label="How firm did it feel?">{after}</section>
    </div>
  );
}

/** Words to watch: each word on a light shade with its ayah, both from the source. */
export function WordsToWatch({ words, verses, memoriseTo, onKnown, told }: {
  words: WatchWord[];
  /** The source's ayat the words are in. */
  verses: MushafVerse[];
  memoriseTo: (verseKey: string) => string;
  onKnown: (word: WatchWord) => void;
  /** A word that came off by itself after three "I had it" in a row. */
  told?: WatchWord | null;
}) {
  const text = useMemo(() => new Map(verses.map((v) => [v.key, wordsOf(v)])), [verses]);
  const wordAt = (w: WatchWord) => text.get(w.verse_key)?.[w.word_position - 1];
  return (
    <div className={`${s.body} ${t.page}`}>
      {told && wordAt(told) && (
        <p className={t.told} role="status">You’ve had <span className={`${m.arabic} ${t.shade}`} lang="ar" translate="no">{wordAt(told)}</span> three times. It’s off your list.</p>
      )}
      {words.length === 0 ? (
        <section className={t.card} aria-label="No words to watch">
          <p>No words to watch.</p>
          <p className={s.muted}>When you mark a word you forgot in a test, it comes here, with its ayah.</p>
        </section>
      ) : (
        <ul className={t.list} aria-label="Words to watch">
          {words.map((w) => (
            <li key={w.verse_key + ':' + w.word_position} className={t.watch}>
              <Link className={t.watchLink} to={memoriseTo(w.verse_key)}>
                <span className={`${m.arabic} ${t.shade}`} lang="ar" translate="no">{wordAt(w)}</span>
                <span className={t.watchBody}><b>{ayahName(w.verse_key)}</b><small>Word {w.word_position} · Practise it by word</small></span>
              </Link>
              <Button variant="secondary" onClick={() => onKnown(w)}>I know it now</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** On a portion's revision day: its words to watch come first. When it's due stays the bank's. */
export function WatchFirst({ portion, words, verses, testTo }: { portion: string; words: WatchWord[]; verses: MushafVerse[]; testTo: string }) {
  const text = new Map(verses.map((v) => [v.key, wordsOf(v)]));
  return (
    <section className={t.card} aria-labelledby="watch-first-h">
      <h2 id="watch-first-h">{words.length === 1 ? '1 word' : `${words.length} words`} to watch in {portion}</h2>
      <ul className={t.chips}>
        {words.map((w) => <li key={w.verse_key + ':' + w.word_position}>
          <span className={`${m.arabic} ${t.shade}`} lang="ar" translate="no">{text.get(w.verse_key)?.[w.word_position - 1]}</span>
          <small>{ayahName(w.verse_key)}</small>
        </li>)}
      </ul>
      <ButtonLink block variant="secondary" to={testTo}>Test yourself</ButtonLink>
    </section>
  );
}

/** No connection, and the portion's page isn't saved on this phone, so there's no text to test on. */
export function TestCantOpen({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={`${s.body} ${t.page}`}>
      <section className={t.card} aria-label="The test can’t open">
        <p role="status"><b>No connection, and this page isn’t saved on this phone yet.</b></p>
        <p className={s.muted}>Open it once while you’re online, and you can test yourself on it offline after that.</p>
        <Button block variant="secondary" onClick={onRetry}>Try again</Button>
      </section>
    </div>
  );
}

/** The whole test: start, each ayah in turn (in order or shuffled within the portion), then the end. */
export function TestRun({ portion, verses, after, watchTo, onWatch, initial }: {
  portion: string;
  verses: MushafVerse[];
  after: ReactNode;
  watchTo: string;
  /** Saves a word she forgot (part 2: her private list). */
  onWatch?: (word: WatchWord) => void;
  /** Pictures only: where the test is opened. */
  initial?: { stage?: 'start' | 'ayah' | 'end'; at?: number; shown?: boolean; results?: Result[]; marked?: WatchWord[]; offline?: boolean };
}) {
  const [stage, setStage] = useState(initial?.stage ?? 'start');
  const [order, setOrder] = useState<number[]>(() => verses.map((_, i) => i));
  const [step, setStep] = useState(initial?.at !== undefined ? order.indexOf(initial.at) : 0);
  const [results, setResults] = useState<Result[]>(initial?.results ?? []);
  const [marked, setMarked] = useState<WatchWord[]>(initial?.marked ?? []);
  function start(shuffled: boolean) {
    const next = verses.map((_, i) => i);
    if (shuffled) for (let i = next.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j]!, next[i]!]; }
    setOrder(next); setStep(0); setResults([]); setStage('ayah');
  }
  function mark(word: WatchWord) {
    setMarked((was) => {
      const there = was.some((w) => w.verse_key === word.verse_key && w.word_position === word.word_position);
      if (!there) onWatch?.(word);
      return there ? was.filter((w) => !(w.verse_key === word.verse_key && w.word_position === word.word_position)) : [...was, word];
    });
  }
  function answer(had: boolean) {
    const index = order[step]!;
    setResults((was) => [...was, { key: verses[index]!.key, had }]);
    if (step + 1 < order.length) setStep(step + 1); else setStage('end');
  }
  if (stage === 'start') return <TestStart portion={portion} verses={verses} onStart={start} offline={initial?.offline} />;
  if (stage === 'end') return <TestEnd results={results} added={marked.length} after={after} watchTo={watchTo} />;
  const index = order[step]!;
  return <TestAyah key={step} verses={verses} index={index} position={step + 1} total={order.length} marked={marked} onMark={mark} onAnswer={answer}
    initialShown={initial?.shown && step === (initial.at !== undefined ? order.indexOf(initial.at) : 0)} />;
}
