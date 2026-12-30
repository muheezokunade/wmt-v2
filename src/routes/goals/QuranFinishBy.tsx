import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonLink } from '../../components/ui';
import { FieldHelp } from '../../components/ui/WhatsThis';
import { useAuth } from '../../lib/auth';
import { monthEnd, newGoalMonth } from '../../lib/goals';
import { useProfile } from '../../lib/you';
import { addDays, sameDayMonthsOn } from '../../lib/simulator/core';
import { workBack } from '../../lib/simulator/explore';
import { newGoalFrom, type Simulated } from '../../lib/simulator/handover';
import { MUSHAF_PAGES } from '../../lib/simulator/quran';
import { amountWords, keptWords, wholeDate } from '../../lib/simulator/words';
import s from './Goals.module.css';
import sim from './Simulator.module.css';
import t from './Simulator2.module.css';

/**
 * GOAL-SIM 2: finishing this reading by a day they choose. It only works it out. The plan to finish (#931) is the one place
 * a day is settled, so it hands over to that where it's on, and to the usual add-goal page where it isn't.
 */
export function QuranFinishBy({ start, place }: { start: string; place: number }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const profile = useProfile(auth.user?.id ?? null);
  const [date, setDate] = useState(() => sameDayMonthsOn(start, 3));
  const from = addDays(start, 1);
  const last = sameDayMonthsOn(start, 120);
  const rate = 0.8;
  const daily = { kind: 'daily' } as const;
  const back = workBack({ target: MUSHAF_PAGES, done: Math.min(place, MUSHAF_PAGES - 1), unit: 'pages', from, to: date, schedule: daily, rate });
  if (back.state !== 'needs') return null;
  function asGoal() {
    if (back.state !== 'needs') return;
    const month = newGoalMonth(profile.data?.time_zone);
    const simulated: Simulated = { goal: newGoalFrom({
      title: `Finish the Qur’an by ${wholeDate(date)}`, actionTitle: `Read ${amountWords(back.amount, 'pages')} of the Qur’an`, pillar: 'faith', unit: 'pages',
      choice: { amount: back.amount, schedule: daily }, rate, from: from > month ? from : month, monthEnd: monthEnd(month),
    }) };
    navigate('/goals/new?from=simulator', { state: { simulated } });
  }
  return (
    <>
      <h2 className={t.h}>Finish by a day you choose</h2>
      <FieldHelp label={<label className={s.label} htmlFor="q-by">The day</label>} help="The day you’d like to finish this reading by. It only shows what that would take." about="the day" />
      <input id="q-by" className={s.input} type="date" min={from} max={last} value={date}
        onChange={(e) => { const d = e.target.value; if (d) setDate(d > last ? last : d < from ? from : d); }} />
      <section className={sim.simResult} style={{ marginTop: 12 }} aria-live="polite">
        <p className={sim.simBig}>About {amountWords(back.amount, 'pages')}</p>
        <p className={sim.simLine}>a day, to finish by about {wholeDate(date)}, if you read {keptWords(rate, true)}.</p>
      </section>
      <div style={{ marginTop: 12 }}>
        {import.meta.env.VITE_QURAN_PLAN === 'true'
          ? <ButtonLink to="/grow/quran/plan" block>Make this my plan</ButtonLink>
          : <Button block onClick={asGoal}>Make this a goal</Button>}
      </div>
    </>
  );
}
