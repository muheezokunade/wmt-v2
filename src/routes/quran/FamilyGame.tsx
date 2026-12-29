/**
 * FAMILY-GAME (Reviewer #830 23:05; the plan at 08:0x): set up on one phone. The host chooses teams, surahs and how
 * many questions. Names live in this screen's state only: nothing is stored or sent. The turns and the end follow once
 * the Reviewer has answered the plan's three questions.
 */
import { useState } from 'react';
import { Button, Chip, ChipGroup, SubHeader } from '../../components/ui';
import { gameQuestions, MAX_TEAMS, MIN_TEAMS, teamNames, type GameQuestion, type HowMany } from '../../lib/familyGame';
import { shownSurahs } from '../../lib/knowASurah';
import k from './KnowASurah.module.css';
import s from './FamilyGame.module.css';

const HOME = '/grow/quran/know';
export type GameSetup = { teams: string[]; questions: GameQuestion[] };

export function FamilySetup({ onStart, random = Math.random }: { onStart: (setup: GameSetup) => void; random?: () => number }) {
  const list = shownSurahs();
  const [count, setCount] = useState(MIN_TEAMS);
  const [typed, setTyped] = useState<string[]>(Array.from({ length: MAX_TEAMS }, () => ''));
  const [surahs, setSurahs] = useState<number[]>(() => list.map((e) => e.surah));
  const [howMany, setHowMany] = useState<HowMany>(10);
  const all = surahs.length === list.length;
  const available = list.filter((e) => surahs.includes(e.surah)).reduce((n, e) => n + e.questions.length, 0);
  const pick = (surah: number) => setSurahs((now) => all ? [surah] : now.includes(surah) ? now.filter((x) => x !== surah) : [...now, surah]);
  return <>
    <SubHeader title="Play as a family" subline="Know a surah" backTo={HOME} />
    <main className={k.page}>
      <p className={k.intro}>One phone, read out loud. Each team answers its own questions, and you tap what they say.</p>
      <section className={s.section} aria-labelledby="fg-teams">
        <h2 id="fg-teams" className={s.label}>Teams</h2>
        <ChipGroup label="How many teams" single>
          {Array.from({ length: MAX_TEAMS - MIN_TEAMS + 1 }, (_, i) => MIN_TEAMS + i).map((n) =>
            <Chip key={n} mode="radio" selected={count === n} onClick={() => setCount(n)}>{n} teams</Chip>)}
        </ChipGroup>
        <div className={s.names}>
          {Array.from({ length: count }, (_, i) => <input key={i} className={s.input} aria-label={`Team ${i + 1}'s name`} placeholder={`Team ${i + 1}`}
            maxLength={24} autoComplete="off" value={typed[i]} onChange={(e) => setTyped((t) => t.map((v, j) => j === i ? e.target.value : v))} />)}
        </div>
        <p className={s.note}>Names are only for this game. Nothing about the game is kept.</p>
      </section>
      <section className={s.section} aria-labelledby="fg-surahs">
        <h2 id="fg-surahs" className={s.label}>Surahs</h2>
        <ChipGroup label="Which surahs">
          <Chip selected={all} onClick={() => setSurahs(list.map((e) => e.surah))}>All</Chip>
          {list.map((e) => <Chip key={e.surah} selected={!all && surahs.includes(e.surah)} onClick={() => pick(e.surah)}>{e.name}</Chip>)}
        </ChipGroup>
      </section>
      <section className={s.section} aria-labelledby="fg-howmany">
        <h2 id="fg-howmany" className={s.label}>Questions</h2>
        <ChipGroup label="How many questions" single>
          {([5, 10, 'all'] as const).map((n) => <Chip key={n} mode="radio" selected={howMany === n} onClick={() => setHowMany(n)}>
            {n === 'all' ? `All ${available}` : n}</Chip>)}
        </ChipGroup>
      </section>
      <Button block className={k.button} disabled={!surahs.length} onClick={() =>
        onStart({ teams: teamNames(typed.slice(0, count)), questions: gameQuestions(surahs, howMany, random) })}>Start</Button>
    </main>
  </>;
}
