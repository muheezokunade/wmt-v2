/**
 * FAMILY-GAME, "Family Qur'an night" (Reviewer #830 08:01): who's playing, then tonight's surah. Names live in this
 * screen's state only: nothing is stored or sent.
 */
import { useState } from 'react';
import { Button, Chip, ChipGroup, SubHeader, TextButton } from '../../components/ui';
import { MAX_PLAYERS, MIN_PLAYERS, playersFrom, type Player } from '../../lib/familyGame';
import { shownSurahs } from '../../lib/knowASurah';
import k from './KnowASurah.module.css';
import s from './FamilyGame.module.css';

const HOME = '/grow/quran/know';
export type GameSetup = { players: Player[]; surah: number };

export function FamilySetup({ onStart }: { onStart: (setup: GameSetup) => void }) {
  const list = shownSurahs();
  const [typed, setTyped] = useState<string[]>(() => Array.from({ length: MIN_PLAYERS }, () => ''));
  const [surah, setSurah] = useState<number | null>(null);
  return <>
    <SubHeader title="Family Qur'an night" subline="Know a surah" backTo={HOME} />
    <main className={k.page}>
      <p className={k.intro}>One phone, read out loud: learn a surah together, show your hands, then climb as a family. About 15 minutes.</p>
      <section className={s.section} aria-labelledby="fg-who">
        <h2 id="fg-who" className={s.label}>Who&apos;s playing?</h2>
        <div className={s.names}>
          {typed.map((name, i) => <div key={i} className={s.nameRow}>
            <input className={s.input} aria-label={`Player ${i + 1}'s name`} placeholder={`Player ${i + 1}`} maxLength={24} autoComplete="off"
              value={name} onChange={(e) => setTyped((t) => t.map((v, j) => j === i ? e.target.value : v))} />
            {typed.length > MIN_PLAYERS && <TextButton aria-label={`Take out player ${i + 1}`} onClick={() => setTyped((t) => t.filter((_, j) => j !== i))}>Take out</TextButton>}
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
