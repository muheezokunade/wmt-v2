/**
 * FAMILY-GAME, "Family Qur'an night" (Reviewer #830 23:05 and 08:01; the shape Muheez said yes to). One phone, two to eight
 * people, about 15 minutes. The rounds, in order:
 *   1. Who's playing? and tonight's surah   2. Learn it together   3. Show your hands
 *   (the two later rounds go here, once Muheez has approved their words)
 *   4. The climb   5. The end
 * The game lives in this screen's memory only: a locked phone or a call comes back to where they were, and nothing is
 * stored or sent. Going back asks first. The only clocks are the 3, 2, 1 and the 60 seconds.
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { Button, ButtonLink, Chip, ChipGroup, LoadError, SubHeader, TextButton } from '../../components/ui';
import {
  CALL_SECONDS, canRemoveTwo, CLIMB_STEPS, COUNTDOWN, endWords, MAX_PLAYERS, MIN_PLAYERS, newGame, play, playersFrom,
  pointsBoard, readerFor, SAFE_STEPS, withoutWithdrawn, type Action, type Game, type GameQuestion, type Help, type Player,
} from '../../lib/familyGame';
import { knownSurah, shownSurahs, type KnownSurah } from '../../lib/knowASurah';
import { notLoaded } from '../../lib/loaded';
import type { QuranLanguage } from '../../lib/quranAyah';
import { readerContent, type MushafVerse } from '../../lib/quranReader';
import { About, Ayah, Cross, Tick, useAyaatOf } from './KnowASurah';
import { ReportQuestion } from './ReportQuestion';
import { onWithdrawnChange, withdrawnTexts } from '../../lib/withdrawnStore';
import { refreshWithdrawn } from '../../lib/questionReports';
import { SpaceContext } from '../../app/space';
import k from './KnowASurah.module.css';
import s from './FamilyGame.module.css';

const HOME = '/grow/quran/know';
const TITLE = "Family Qur'an night";
export type GameSetup = { players: Player[]; surah: number };

export function FamilySetup({ onStart, names }: { onStart: (setup: GameSetup) => void; names?: string[] }) {
  const list = shownSurahs();
  const [typed, setTyped] = useState<string[]>(() => names?.length ? names : Array.from({ length: MIN_PLAYERS }, () => ''));
  const [surah, setSurah] = useState<number | null>(null);
  return <>
    <SubHeader title={TITLE} subline="Know a surah" backTo={HOME} />
    <main className={k.page}>
      <p className={k.intro}>One phone, read out loud: learn a surah together, show your hands, then climb as a family. About 15 minutes.</p>
      <section className={s.section} aria-labelledby="fg-who">
        <h2 id="fg-who" className={s.label}>Who&apos;s playing?</h2>
        <div className={s.names}>
          {typed.map((name, i) => <div key={i} className={s.nameRow}>
            <input className={s.input} aria-label={`Player ${i + 1}'s name`} placeholder={`Player ${i + 1}`} maxLength={24} autoComplete="off"
              value={name} onChange={(e) => setTyped((t) => t.map((v, j) => j === i ? e.target.value : v))} />
            {typed.length > MIN_PLAYERS && <TextButton aria-label={`Remove player ${i + 1}`} onClick={() => setTyped((t) => t.filter((_, j) => j !== i))}>Remove</TextButton>}
          </div>)}
        </div>
        {typed.length < MAX_PLAYERS && <TextButton className={s.add} onClick={() => setTyped((t) => [...t, ''])}>Add a name</TextButton>}
        <p className={s.note}>Names are only for tonight. Nothing about the game is kept.</p>
      </section>
      <section className={s.section} aria-labelledby="fg-surah">
        <h2 id="fg-surah" className={s.label}>Tonight&apos;s surah</h2>
        <ChipGroup label="Tonight's surah" single>
          {list.map((e) => <Chip key={e.surah} mode="radio" selected={surah === e.surah} onClick={() => setSurah(e.surah)}>{e.name}</Chip>)}
        </ChipGroup>
      </section>
      <Button block className={k.button} disabled={surah === null} onClick={() => surah !== null && onStart({ players: playersFrom(typed), surah })}>Start</Button>
    </main>
  </>;
}

/** The 3, 2, 1 and the 60 seconds: a number that changes once a second. With reduce motion it changes without moving. */
function useCountdown(from: number, running: boolean, onDone: () => void) {
  const [left, setLeft] = useState(from);
  // Back to the start whenever it's stopped, so the next run never begins at 0.
  useEffect(() => { if (!running) setLeft(from); }, [running, from]);
  useEffect(() => {
    if (!running) return undefined;
    if (left <= 0) { onDone(); return undefined; }
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [running, left]); // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

/** A question's ayah with its explanation, or the surah's introduction when the question is about the whole surah. */
function AyahFor({ g, verses }: { g: GameQuestion; verses: Map<number, MushafVerse> }) {
  return g.q.ayah === null ? <About entry={g.entry} />
    : <ol className={k.list}><Ayah number={g.q.ayah} verse={verses.get(g.q.ayah)} explanation={g.entry.explanations[g.q.ayah - 1]!} /></ol>;
}

/** The choices with their numbers, so each one is a number of fingers. */
function Choices({ g, picked, removed = [], reveal, onPick }: { g: GameQuestion; picked?: string | null; removed?: string[]; reveal: boolean; onPick?: (c: string) => void }) {
  return <ol className={`${k.choices} ${s.choices}`} aria-label="Choices">
    {g.choices.map((choice, i) => {
      const gone = removed.includes(choice);
      const state = reveal ? (choice === g.q.answer ? 'right' : choice === picked ? 'wrong' : undefined) : choice === picked ? 'picked' : undefined;
      return <li key={choice}>
        <button type="button" className={`${k.choice} ${s.choice}`} data-state={state} data-gone={gone || undefined}
          disabled={!onPick || reveal || gone} aria-pressed={onPick && !reveal ? choice === picked : undefined}
          aria-label={gone ? `${i + 1}, taken away` : undefined} onClick={() => onPick?.(choice)}>
          <span className={s.number} aria-hidden={gone || undefined}>{i + 1}</span>
          <span className={k.choiceText}>{gone ? '' : choice}</span>
          {state === 'right' && <><Tick /><span className={k.srOnly}>, the right answer</span></>}
          {state === 'wrong' && <><Cross /><span className={k.srOnly}>, your answer, not right</span></>}
        </button>
      </li>;
    })}
  </ol>;
}

function Learn({ game, entry, verses, act }: { game: Game; entry: KnownSurah; verses: Map<number, MushafVerse>; act: (a: Action) => void }) {
  const n = game.ayah + 1, last = n === entry.explanations.length;
  return <section className={s.round} aria-labelledby="fg-learn">
    <p className={k.count}>Learn it together · Ayah {n} of {entry.explanations.length}</p>
    <h2 id="fg-learn" className={s.big}>{readerFor(game, game.ayah).name}, read this one aloud</h2>
    <ol className={k.list}><Ayah number={n} verse={verses.get(n)} explanation={entry.explanations[game.ayah]!} /></ol>
    <Button block className={k.button} onClick={() => act({ type: 'nextAyah' })}>{last ? 'Show your hands' : 'Next ayah'}</Button>
    {game.ayah > 0 && <Button block variant="secondary" className={`${k.button} ${k.soft}`} onClick={() => act({ type: 'prevAyah' })}>The ayah before</Button>}
  </section>;
}

function Hands({ game, verses, act }: { game: Game; verses: Map<number, MushafVerse>; act: (a: Action) => void }) {
  const { index, stage, got } = game.handsState, g = game.hands[index]!;
  const left = useCountdown(COUNTDOWN, stage === 'countdown', () => act({ type: 'reveal' }));
  return <section className={s.round} aria-labelledby="fg-hands">
    <p className={k.count}>Show your hands · Question {index + 1} of {game.hands.length}</p>
    <h2 id="fg-hands" className={s.big}>{g.q.question}</h2>
    {stage === 'countdown'
      ? <p className={s.countdown} role="timer" aria-live="assertive" aria-label={`${left}`}>{left > 0 ? left : 'Hands up!'}</p>
      : <Choices g={g} reveal={stage === 'answer'} />}
    {stage === 'question' && <>
      <p className={k.intro}>Everyone picks a number. Keep it hidden until 3, 2, 1.</p>
      <Button block className={k.button} onClick={() => act({ type: 'countdown' })}>Hands ready? 3, 2, 1</Button>
    </>}
    {stage === 'answer' && <>
      <p className={k.right}><Tick />The answer is {g.choices.indexOf(g.q.answer) + 1}: {g.q.answer}</p>
      <AyahFor g={g} verses={verses} />
      <ReportQuestion surah={g.entry.surah} q={g.q} />
      <section aria-labelledby="fg-got">
        <h3 id="fg-got" className={s.label}>Who got it? Tap each name</h3>
        <ChipGroup label="Who got it">
          {game.players.map((p) => <Chip key={p.id} selected={got.includes(p.id)} onClick={() => act({ type: 'toggleGot', player: p.id })}>{p.name}</Chip>)}
        </ChipGroup>
      </section>
      <Button block className={k.button} onClick={() => act({ type: 'nextHand' })}>{index + 1 < game.hands.length ? 'Next question' : 'On to the climb'}</Button>
    </>}
  </section>;
}

const HELP_WORDS: Record<Help, string> = { remove: 'Remove two', ayah: 'Show the ayah', call: 'Call another family' };

function Climb({ game, verses, act }: { game: Game; verses: Map<number, MushafVerse>; act: (a: Action) => void }) {
  const c = game.climbState, g = game.climb[c.step]!;
  const right = c.locked && c.picked === g.q.answer;
  const call = useCountdown(CALL_SECONDS, c.calling, () => act({ type: 'endCall' }));
  const helps = (['remove', 'ayah', 'call'] as const).filter((h) => !c.used.includes(h) && (h !== 'remove' || canRemoveTwo(g)));
  return <section className={s.round} aria-labelledby="fg-climb">
    <ol className={s.steps} aria-label={`Step ${c.step + 1} of ${CLIMB_STEPS}`}>
      {Array.from({ length: CLIMB_STEPS }, (_, i) => <li key={i} data-now={i === c.step || undefined} data-done={i < c.step || undefined}
        data-safe={(SAFE_STEPS as readonly number[]).includes(i + 1) || undefined}>{i + 1}{(SAFE_STEPS as readonly number[]).includes(i + 1) && <span className={k.srOnly}>, a safe step</span>}</li>)}
    </ol>
    <p className={k.count}>The climb · Step {c.step + 1} of {CLIMB_STEPS}{(SAFE_STEPS as readonly number[]).includes(c.step + 1) ? ' · a safe step' : ''} · {g.entry.name}</p>
    <h2 id="fg-climb" className={s.big}>{g.q.question}</h2>
    <Choices g={g} picked={c.picked} removed={c.removed} reveal={c.locked} onPick={(choice) => act({ type: 'pick', choice })} />
    {c.calling && <p className={s.call} role="timer" aria-live="polite">Call another family: {call} seconds
      <TextButton onClick={() => act({ type: 'endCall' })}>Done</TextButton></p>}
    {c.ayahShown && !c.locked && <AyahFor g={g} verses={verses} />}
    {!c.locked && <>
      <p className={k.intro}>Agree together, then:</p>
      <Button block className={k.button} disabled={c.picked === null} onClick={() => act({ type: 'final' })}>That&apos;s our final answer</Button>
      {helps.length > 0 && <div className={s.helps} role="group" aria-label="Helps, once each">
        {helps.map((h) => <Button key={h} variant="secondary" className={`${k.button} ${k.soft}`} onClick={() => act({ type: 'help', help: h })}>{HELP_WORDS[h]}</Button>)}
      </div>}
    </>}
    {c.locked && <>
      {right ? <p className={k.right}><Tick />That&apos;s right.</p> : <p className={k.wrong}><Cross />The answer is {g.q.answer}.</p>}
      <AyahFor g={g} verses={verses} />
      <ReportQuestion surah={g.entry.surah} q={g.q} />
      {!right && <p className={k.intro}>{c.reached ? `The climb ends at safe step ${c.reached}.` : 'The climb ends here.'}</p>}
      <Button block className={k.button} onClick={() => act({ type: 'nextStep' })}>{c.reached !== null ? 'See how far you climbed' : 'Next step'}</Button>
    </>}
  </section>;
}

function End({ game, onAgain }: { game: Game; onAgain: () => void }) {
  return <section className={s.round} aria-labelledby="fg-end">
    <h2 id="fg-end" className={s.big}>{endWords(game.climbState.reached, knownSurah(game.surah)?.name ?? '')}</h2>
    {/* c846, 2: no points unless a question of Show your hands was answered. */}
    {game.handsDone > 0 && <section aria-labelledby="fg-points">
      <h3 id="fg-points" className={s.label}>Tonight&apos;s points</h3>
      <ol className={s.board}>
        {pointsBoard(game).map((row) => <li key={row.id}><span>{row.name}</span><span className={s.points}>{row.points}</span></li>)}
      </ol>
    </section>}
    <Button block className={k.button} onClick={onAgain}>Play again</Button>
    <ButtonLink block variant="secondary" className={`${k.button} ${k.soft}`} to={HOME}>Back to Know a surah</ButtonLink>
  </section>;
}

export function FamilyNight({ setup, load = readerContent, language = 'en', random, onAgain }: {
  setup: GameSetup; load?: typeof readerContent; language?: QuranLanguage; random?: () => number; onAgain: () => void;
}) {
  const [game, setGame] = useState<Game>(() => newGame(setup.players, setup.surah, random));
  const [ending, setEnding] = useState(false);
  // QUESTION-REPORT: a question withdrawn mid-night leaves the ones still to come.
  useEffect(() => onWithdrawnChange(() => setGame((now) => withoutWithdrawn(now, withdrawnTexts(), random))), [random]);
  // The list is read again as each round starts, so a withdrawal made during the night reaches it within a round.
  const space = useContext(SpaceContext)?.id;
  useEffect(() => { if (space) void refreshWithdrawn(space); }, [space, game.phase]);
  const entry = knownSurah(setup.surah)!;
  const entries = useMemo(() => [...new Map([entry, ...game.hands.map((g) => g.entry), ...game.climb.map((g) => g.entry)].map((e) => [e.surah, e])).values()], [entry, game.hands, game.climb]);
  const { reads, bySurah } = useAyaatOf(entries, language, load);
  const act = (a: Action) => { setGame((now) => play(now, a)); if (a.type !== 'toggleGot' && a.type !== 'pick') window.scrollTo?.({ top: 0 }); };
  const playing = game.phase !== 'end';
  // Going back, by the header or the phone's own back, asks first.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => playing && currentLocation.pathname !== nextLocation.pathname);
  const asking = ending || blocker.state === 'blocked';
  const keep = () => { setEnding(false); if (blocker.state === 'blocked') blocker.reset(); };
  const end = () => { setEnding(false); if (blocker.state === 'blocked') blocker.proceed(); else setGame((now) => ({ ...now, phase: 'end' })); };
  const versesFor = (g?: GameQuestion) => (g ? bySurah.get(g.entry.surah) : bySurah.get(entry.surah)) ?? new Map<number, MushafVerse>();

  return <>
    <SubHeader title={TITLE} subline={entry.name} onBack={() => (playing ? setEnding(true) : onAgain())} />
    <main className={`${k.page} ${s.game}`}>
      {asking && <section className={s.ask} role="alertdialog" aria-labelledby="fg-ask">
        <h2 id="fg-ask" className={s.label}>End the game?</h2>
        <p className={k.intro}>Nothing about it is kept.</p>
        <Button block className={k.button} onClick={end}>End the game</Button>
        <Button block variant="secondary" className={`${k.button} ${k.soft}`} onClick={keep}>Keep playing</Button>
      </section>}
      {!asking && <>
        {/* An ayah that won't load: say so, Try again, and the game goes on without it. */}
        {reads.some(notLoaded) && <LoadError strip what="the ayaat" reads={reads} />}
        {game.phase === 'learn' && <Learn game={game} entry={entry} verses={versesFor()} act={act} />}
        {game.phase === 'hands' && <Hands game={game} verses={versesFor(game.hands[game.handsState.index])} act={act} />}
        {game.phase === 'climb' && <Climb game={game} verses={versesFor(game.climb[game.climbState.step])} act={act} />}
        {game.phase === 'end' && <End game={game} onAgain={onAgain} />}
        {playing && <TextButton className={s.endGame} onClick={() => setEnding(true)}>End game</TextButton>}
      </>}
    </main>
  </>;
}

/** The page: set up, then the night; Play again goes back to set-up with tonight's names. */
export function FamilyGamePage({ load, random, language }: { load?: typeof readerContent; random?: () => number; language?: QuranLanguage }) {
  const [setup, setSetup] = useState<GameSetup | null>(null);
  const [names, setNames] = useState<string[] | undefined>(undefined);
  if (!setup) return <FamilySetup names={names} onStart={setSetup} />;
  return <FamilyNight key={JSON.stringify(setup)} setup={setup} load={load} random={random} language={language}
    onAgain={() => { setNames(setup.players.map((p) => (/^Player \d+$/.test(p.name) ? '' : p.name))); setSetup(null); }} />;
}

export function Component() {
  return <FamilyGamePage />;
}
