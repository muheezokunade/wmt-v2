import { lazy, Suspense, useState } from 'react';
import { Chip, ChipGroup } from '../../components/ui';
import { project } from '../../lib/simulator/core';
import { shown } from '../../lib/simulator/general';
import { PAUSES_NOTE } from '../../lib/simulator/words';
import { aboutDate, keepFor, MUSHAF_PAGES, readingFinish, readingsFrom, readingsFromWords, type ReadingPace } from '../../lib/simulator/quran';
import { keepWords } from '../../lib/simulator/words';
import s from './Goals.module.css';
import sim from './Simulator.module.css';

/**
 * GOAL-SIM 1b (quran-assessment.md, step 1b; Reviewer #830 07:16): Qur'an reading only. Two states:
 * - **Their own pace** (14 days of records or more, and the number not changed): the last 30 days ÷ 30, so the days they
 *   missed are already in it. No slider: it would count them twice.
 * - **A plan** (no records yet, or they changed the number): how often they'd read, with the slider.
 * It never says memorised, never counts a reward, never says "behind". Loaded only with a Qur'an simulation.
 */
/** GOAL-SIM 2: left out of the build while either switch is off. */
const FinishBy = import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true'
  ? lazy(() => import('./QuranFinishBy').then((m) => ({ default: m.QuranFinishBy }))) : null;
type Span = '30' | '90' | '365';
const SPANS: ReadonlyArray<{ id: Span; name: string }> = [{ id: '30', name: '30 days' }, { id: '90', name: '3 months' }, { id: '365', name: 'A year' }];
const KEEPS = [5, 6, 8, 9, 10];
const readWords = (keep: number) => (keep >= 1 ? 'every day' : keepWords(keep));

export function QuranSimulator({ start, place: logged, pace: real, unread = false }: {
  /** The member's today, 'YYYY-MM-DD'. */
  start: string;
  /** Pages read in this reading, from their khatm place (0 to 604). */
  place: number;
  /** Their pages a day over the last 30 days, or null before 14 days of records. */
  pace: number | null;
  /** Their record couldn't be read: say so, and they type a number. */
  unread?: boolean;
}) {
  const [typed, setTyped] = useState<number | null>(null);
  const [keep, setKeep] = useState(8);
  const [span, setSpan] = useState<Span>('365');
  const place = Math.min(MUSHAF_PAGES, Math.max(0, logged));
  const pace: ReadingPace = real != null && typed === null ? { kind: 'own', perDay: real } : { kind: 'plan', perDay: typed ?? real ?? 4, keep: keep / 10 };
  const finish = readingFinish(place, pace, start);
  const finishAll = pace.kind === 'plan' ? readingFinish(place, { ...pace, keep: 1 }, start) : null;
  const period = span === '365' ? { kind: 'calendar', unit: 'year', count: 1 } as const : { kind: 'days', count: Number(span) } as const;
  const r = project({ amount: pace.perDay, schedule: { kind: 'daily' }, start, period }, keepFor(pace));
  const split = readingsFrom(place, r.total);
  const spanWords = span === '365' ? 'In a year' : span === '90' ? 'In three months' : 'In 30 days';

  return (
    <>
      <section className={sim.simResult} aria-live="polite">
        <p className={sim.simLine}>This reading would finish</p>
        <p className={sim.simBig}>{finish ? `About ${aboutDate(finish, start)}` : 'Not at this pace'}</p>
        {pace.kind === 'own'
          ? <p className={sim.simLine}>{FinishBy ? 'at your own pace' : 'at your pace in the last 30 days'}, {shown(pace.perDay)} pages a day.</p>
          : <p className={sim.simLine}>if you read {readWords(keep / 10)}.{finishAll && keep < 10 ? ` ${aboutDate(finishAll, start)} if you read every day.` : ''}</p>}
        <p className={sim.simNote}>{unread ? 'Your reading couldn’t be read just now, so this is from the start of a reading. Type the pages a day you’d read.'
          : place > 0 ? `From page ${shown(place)} of ${MUSHAF_PAGES}, what you’ve logged.` : 'From the start of a new reading.'}</p>
        <p className={sim.simNote}>{FinishBy ? 'An estimate, not a promise.' : PAUSES_NOTE}</p>
      </section>

      {pace.kind === 'plan' && (
        <>
          <label className={s.label} htmlFor="q-keep">How often you read</label>
          <input id="q-keep" className={sim.simSlider} type="range" min={0} max={10} step={1} value={keep}
            aria-valuetext={readWords(keep / 10)} onChange={(e) => setKeep(Number(e.target.value))} />
          <div className={sim.simKeeps} role="radiogroup" aria-label="How often you read, quick choices">
            {KEEPS.map((k) => <Chip key={k} mode="radio" selected={keep === k} className={sim.simKeep} onClick={() => setKeep(k)}>{k * 10}%</Chip>)}
          </div>
          <p className={s.help} style={{ marginTop: 14 }}>Moving this changes nothing in your reading or your goals.</p>
        </>
      )}

      <label className={s.label} htmlFor="q-pace">Pages a day</label>
      <input id="q-pace" className={s.input} inputMode="decimal" type="number" min={0} step={0.5} value={pace.perDay}
        onChange={(e) => setTyped(Math.max(0, Number(e.target.value) || 0))} />
      {real == null && !unread && <p className={s.help} style={{ marginTop: 8 }}>From what you plan to read. Your own pace shows here after 14 days of reading.</p>}
      {real != null && typed !== null && (
        <button type="button" className={sim.simLink} onClick={() => setTyped(null)}><strong>Use my own pace</strong> ({shown(real)} pages a day)</button>
      )}

      <span className={s.label}>How much reading</span>
      <ChipGroup label="How much reading" single>
        {SPANS.map((o) => <Chip key={o.id} mode="radio" selected={span === o.id} onClick={() => setSpan(o.id)}>{o.name}</Chip>)}
      </ChipGroup>
      <section className={sim.simResult} style={{ marginTop: 12 }}>
        <p className={sim.simLine}>
          {spanWords}: about {shown(split.pages)} {split.pages === 1 ? 'page' : 'pages'}. {readingsFromWords(split)}
        </p>
      </section>
      {FinishBy && <Suspense fallback={null}><FinishBy start={start} place={place} /></Suspense>}
    </>
  );
}
