import { useState } from 'react';
import { Chip, ChipGroup } from '../../components/ui';
import { shortDay } from '../../lib/excused';
import { project } from '../../lib/simulator/core';
import { shown } from '../../lib/simulator/general';
import { khatmDate, MUSHAF_PAGES, readingsWords } from '../../lib/simulator/quran';
import { keepWords } from '../../lib/simulator/words';
import s from './Goals.module.css';
import sim from './Simulator.module.css';

/**
 * GOAL-SIM 1b (quran-assessment.md, steps 1b and section 5): Qur'an reading only. When a reading would finish at this
 * pace, and how much reading a period holds, in readings rounded down. It never says memorised, never counts a reward,
 * and never says "behind". The place is what they've logged; their pace is the last 30 days once there are 14 days of
 * records, otherwise what they plan. Loaded only with a Qur'an simulation, so the general simulator carries none of it.
 */
type Span = '30' | '90' | '365';
const SPANS: ReadonlyArray<{ id: Span; name: string }> = [{ id: '30', name: '30 days' }, { id: '90', name: '3 months' }, { id: '365', name: 'A year' }];
const KEEPS = [5, 6, 8, 9, 10];

export function QuranSimulator({ start, place: logged, pace: real }: {
  /** The member's today, 'YYYY-MM-DD'. */
  start: string;
  /** Pages read in this reading, from their khatm place (0 to 604). */
  place: number;
  /** Their pages a day over the last 30 days, or null before 14 days of records. */
  pace: number | null;
}) {
  const [perDay, setPerDay] = useState(() => real ?? 4);
  const [keep, setKeep] = useState(8);
  const [span, setSpan] = useState<Span>('365');
  const place = Math.min(MUSHAF_PAGES, Math.max(0, logged));
  const finish = khatmDate(place, { perDay, start }, keep / 10);
  const finishAll = khatmDate(place, { perDay, start }, 1);
  const period = span === '365' ? { kind: 'calendar', unit: 'year', count: 1 } as const : { kind: 'days', count: Number(span) } as const;
  const r = project({ amount: perDay, schedule: { kind: 'daily' }, start, period }, keep / 10);
  const spanWords = span === '365' ? 'In a year' : span === '90' ? 'In three months' : 'In 30 days';

  return (
    <>
      <section className={sim.simResult} aria-live="polite">
        <p className={sim.simLine}>This reading would finish</p>
        <p className={sim.simBig}>{finish ? `About ${shortDay(finish)}` : 'Not at this pace'}</p>
        <p className={sim.simLine}>if you keep {keepWords(keep / 10)}.{finishAll && keep < 10 ? ` ${shortDay(finishAll)} if you keep every day.` : ''}</p>
        <p className={sim.simNote}>{place > 0 ? `From page ${shown(place)} of ${MUSHAF_PAGES}, what you’ve logged.` : 'From the start of a new reading.'}</p>
      </section>

      <label className={s.label} htmlFor="q-keep">How often you keep it</label>
      <input id="q-keep" className={sim.simSlider} type="range" min={0} max={10} step={1} value={keep}
        aria-valuetext={keepWords(keep / 10)} onChange={(e) => setKeep(Number(e.target.value))} />
      <div className={sim.simKeeps} role="radiogroup" aria-label="How often you keep it, quick choices">
        {KEEPS.map((k) => <Chip key={k} mode="radio" selected={keep === k} className={sim.simKeep} onClick={() => setKeep(k)}>{k * 10}%</Chip>)}
      </div>
      <p className={s.help} style={{ marginTop: 14 }}>Moving this changes nothing in your reading or your goals.</p>

      <label className={s.label} htmlFor="q-pace">Pages a day</label>
      <input id="q-pace" className={s.input} inputMode="decimal" type="number" min={0} step={0.5} value={perDay}
        onChange={(e) => setPerDay(Math.max(0, Number(e.target.value) || 0))} />
      <p className={s.help} style={{ marginTop: 8 }}>{real != null ? `Your pace in the last 30 days: ${shown(real)} pages a day.` : 'From what you plan to read. Your own pace shows here after 14 days of reading.'}</p>

      <span className={s.label}>How much reading</span>
      <ChipGroup label="How much reading" single>
        {SPANS.map((o) => <Chip key={o.id} mode="radio" selected={span === o.id} onClick={() => setSpan(o.id)}>{o.name}</Chip>)}
      </ChipGroup>
      <section className={sim.simResult} style={{ marginTop: 12 }}>
        <p className={sim.simLine}>{spanWords}: about {shown(Math.floor(r.total))} pages, {readingsWords(r.total)}.</p>
      </section>
    </>
  );
}
