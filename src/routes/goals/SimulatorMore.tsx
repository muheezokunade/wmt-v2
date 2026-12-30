import { Link } from 'react-router-dom';
import { ChevronIcon } from '../../components/ui/icons';
import { project, type SimSchedule, type SimSpan } from '../../lib/simulator/core';
import { milestones, otherWays, waysToKeep, type Choice, type Milestone } from '../../lib/simulator/explore';
import { MARK, type SimLine } from '../../lib/simulator/projection';
import { aboutDate, aboutWords, amountWords, keptWords, scheduleWords } from '../../lib/simulator/words';
import t from './Simulator2.module.css';

/**
 * GOAL-SIM 2, under the simulator's answer: the same goal kept at their own pace, WMT's mark and every time; other ways to
 * do it; and the dates on the way. All worked out from what's on the screen: nothing is read or saved here.
 */
export function SimulatorMore({ now, unit, start, pauses, end, spanWords, keep, own, line, onChoose, back }: {
  now: Choice;
  unit: string;
  /** The first day the answer above counts from: the member's today. */
  start: string;
  pauses: readonly SimSpan[];
  end: string;
  spanWords: string;
  keep: number;
  own: number | null;
  /** The goal as it stands, with what's tried here in it. For the dates on the way. */
  line: SimLine;
  onChoose: (choice: Choice) => void;
  back: string;
}) {
  const added = (c: { amount: number; schedule: SimSchedule }, rate: number) =>
    Math.min(project({ ...c, start, period: { kind: 'until', date: end }, pauses }, rate).added, line.most ?? Infinity);
  const daily = now.schedule.kind === 'daily';
  const ways = waysToKeep(own);
  const most = added(now, 1);
  const others = otherWays(now, unit);
  const marks = milestones(line, { kind: 'rate', rate: keep }, start, end);
  if (!(most > 0)) return null;
  return (
    <>
      <h2 className={t.h}>Side by side</h2>
      <p className={t.sub}>{capital(spanWords)}, {amountWords(now.amount, unit)} {scheduleWords(now.schedule)}.</p>
      <ul className={`${t.list} ${t.card}`}>
        {ways.map((w) => (
          <li key={w.id} className={t.way}>
            <div className={t.wayTop}>
              <span className={t.wayName}>
                {w.id === 'own' ? 'Your own pace' : w.id === 'mark' ? 'WMT’s mark' : daily ? 'Every day' : 'Every time'}
                {w.id === 'own' && <small>{w.rate < 1 ? `Lately, about ${keptWords(w.rate, daily)}` : 'Lately, from what you’ve logged'}</small>}
                {w.id === 'mark' && <small>{capital(keptWords(MARK, daily))}</small>}
              </span>
              <span className={t.wayValue}>About {aboutWords(added(now, w.rate), unit)}</span>
            </div>
            <div className={t.bar} data-own={w.id === 'own' ? '' : undefined} aria-hidden="true"><span style={{ width: `${Math.round((added(now, w.rate) / most) * 100)}%` }} /></div>
          </li>
        ))}
        <li><p className={t.insight}>{insight(own, added(now, MARK) - added(now, own ?? 0), unit, daily)}</p></li>
      </ul>

      {others.length > 0 && (
        <>
          <h2 className={t.h}>Other ways to do it</h2>
          <p className={t.sub}>Kept just as often. Tap one to try it here.</p>
          <ul className={t.list}>
            {others.map((c) => (
              <li key={`${c.amount} ${c.schedule.kind}`}>
                <button type="button" className={t.pick} onClick={() => onChoose(c)}>
                  <strong>{amountWords(c.amount, unit)} {scheduleWords(c.schedule)}</strong>
                  <span>about {aboutWords(added(c, keep), unit)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {marks.length > 0 && (
        <>
          <h2 className={t.h}>On the way</h2>
          <p className={t.sub}>{line.recorded.amount > 0 ? `With the ${amountWords(line.recorded.amount, unit)} you’ve logged since 1 January. ` : ''}{line.counts.length > 1 ? 'Everything in this goal together. ' : ''}These dates are estimates.</p>
          <Path marks={marks} unit={unit} today={start} />
        </>
      )}

      <Link to={back} className={t.next}>
        <span>Work back from a target<small>Choose where you want to be, and see what it takes</small></span>
        <ChevronIcon />
      </Link>
    </>
  );
}

export function Path({ marks, unit, today }: { marks: readonly Milestone[]; unit: string; today: string }) {
  return (
    <ol className={`${t.list} ${t.card} ${t.path}`}>
      {marks.map((m) => (
        <li key={m.at}>
          <span>{m.part === 100 ? `All of it: ${amountWords(m.at, unit)}` : m.part ? `${m.part === 50 ? 'Half' : m.part === 25 ? 'A quarter' : 'Three quarters'}: ${amountWords(m.at, unit)}` : amountWords(m.at, unit)}</span>
          <time dateTime={m.date}>about {aboutDate(m.date, today)}</time>
        </li>
      ))}
    </ol>
  );
}

/** One sentence on the numbers above. It never asks for more each time, and never puts 80% above someone past it. */
function insight(own: number | null, gain: number, unit: string, daily: boolean): string {
  if (own === null) return 'From what you plan. Your own pace shows here once there’s enough to go by. Small actions add up.';
  if (own < MARK) return `Keeping it ${keptWords(MARK, daily)} could add about ${aboutWords(gain, unit)}, with nothing more to do each time.`;
  if (own === MARK) return 'Your own pace is WMT’s mark. Small actions add up.';
  return 'Your own pace is past WMT’s mark already. Keep showing up.';
}

const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
