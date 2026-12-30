import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, SubHeader } from '../../components/ui';
import { FieldHelp } from '../../components/ui/WhatsThis';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useProfile } from '../../lib/you';
import { goalWindow, monthEnd, monthStart, newGoalMonth, useGoals } from '../../lib/goals';
import { useGoalSimLines } from '../../lib/goalSimRecord';
import { addDays, daysBetween, todayFor, type SimSchedule } from '../../lib/simulator/core';
import { milestones, stepFor, workBack, type Instead } from '../../lib/simulator/explore';
import { BOOK_PAGES } from '../../lib/simulator/general';
import { newGoalFrom, savedSchedule, type Simulated } from '../../lib/simulator/handover';
import type { SimLines } from '../../lib/simulator/lines';
import type { SimLine } from '../../lib/simulator/projection';
import { applyLeadsTo, isPrayerTitle, savableAmount, simulable } from '../../lib/simulator/simulable';
import { aboutDate, aboutWords, amountWords, BOOKED_NOTE, keptWords, scheduleWords, wholeDate } from '../../lib/simulator/words';
import { HowOften } from './HowOften';
import { KeepPicker } from './KeepPicker';
import { NumberField } from './NumberField';
import { Path } from './SimulatorMore';
import s from './Goals.module.css';
import sim from './Simulator.module.css';
import t from './Simulator2.module.css';

/**
 * GOAL-SIM 2: from where they want to be, back to what it takes each time. Nothing is saved here: a new goal opens in the
 * usual page filled in, and a running action keeps its own way of changing. Only behind both switches.
 */
const isBooks = (unit: string) => /^books?$/i.test(unit.trim());

export function Component() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const space = useSpace();
  const auth = useAuth();
  const user = auth.user?.id ?? null;
  const profile = useProfile(user);
  const now = new Date();
  const today = todayFor(now, profile.data?.time_zone);
  const goals = useGoals(space.id, user, monthStart(now));
  const goal = goals.data?.find((g) => g.id === params.get('goal'));
  const action = goal?.actions.filter((a) => simulable({ title: a.title }))[Number(params.get('action') ?? 0)];
  const lines = useGoalSimLines(space.id, user, today, !profile.isLoading);
  const off = [...(lines.data?.off ?? []), ...(lineOf(lines.data, action?.series_id)?.offFor?.[action?.series_id ?? ''] ?? [])];
  const line = lineOf(lines.data, action?.series_id);
  const own = line?.ownRate ?? null;

  const [typedUnit, setUnit] = useState<string | null>(null);
  const [wanted, setWanted] = useState<number | null>(null);
  const [pages, setPages] = useState<number | null>(BOOK_PAGES);
  const [typedDone, setDone] = useState<number | null | undefined>(undefined);
  const [typedDate, setDate] = useState<string | null>(null);
  const [typedHow, setHow] = useState<SimSchedule | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [most, setMost] = useState<number | null>(null);

  const unit = typedUnit ?? line?.unit ?? params.get('unit') ?? goal?.target_unit ?? 'pages';
  const books = isBooks(unit);
  const each = books ? 'pages' : unit;
  const done = typedDone === undefined ? (typedUnit === null ? line?.recorded.amount ?? 0 : 0) : typedDone ?? 0;
  const date = typedDate ?? yearOn(today);
  const schedule: SimSchedule = typedHow ?? (action ? (action.schedule === 'days' ? { kind: 'days', days: action.days ?? [] } : { kind: action.schedule }) : { kind: 'daily' });
  const rate = chosen ?? own ?? 0.8;
  const daily = schedule.kind === 'daily';
  const target = (wanted ?? 0) * (books ? pages || BOOK_PAGES : 1);
  const from = addDays(today, 1);
  const prayers = isPrayerTitle(unit);
  const back = wanted && !prayers ? workBack({ target, done, unit: each, from, to: date, schedule, rate, off, most }) : null;
  const need = back?.state === 'needs' ? back : null;
  const path: SimLine | null = need && { key: 'back', goal: null, activity: 'general', unit: each, recorded: { amount: done, from: today }, ownRate: null, off, counts: [{ series: '', title: '', amount: need.amount, schedule }] };
  const marks = path ? milestones(path, { kind: 'rate', rate }, today, addDays(date, 31), { target }) : [];
  const limit = `${Number(today.slice(0, 4)) + 10}${today.slice(4, 8)}28`;

  const same = Boolean(goal && action && (line ? line.unit === each : goal.target_unit === each));
  const leads = same ? applyLeadsTo({ existingAction: true, canChangeGoal: goalWindow(now).open }) : 'save';
  function carryOn(amount: number) {
    if (same && goal && action) {
      const simulated: Simulated = { actionId: action.id, amount: savableAmount(amount).amount, ...savedSchedule(schedule) };
      navigate(leads === 'request' ? `/goals/${goal.id}/change/${action.id}?month=${goal.month}` : `/goals/${goal.id}/edit`, { state: { simulated } });
      return;
    }
    const month = newGoalMonth(profile.data?.time_zone);
    const simulated: Simulated = { goal: newGoalFrom({
      title: `${books ? amountWords(wanted!, 'books') : amountWords(target, unit)} by ${wholeDate(date)}`,
      pillar: goal?.pillar, unit: each, choice: { amount, schedule }, rate, from: from > month ? from : month, monthEnd: monthEnd(month),
    }) };
    navigate('/goals/new?from=simulator', { state: { simulated } });
  }
  function instead(i: Instead) {
    if (i.kind === 'later') setDate(i.date);
    else if (i.kind === 'oftener') setHow(i.schedule);
    else {
      // In whole books, when that's how they said it.
      if (books) setWanted(Math.floor((i.target / (pages || BOOK_PAGES)) * 10) / 10);
      else setWanted(i.target);
    }
    window.scrollTo({ top: 0 });
  }

  return (
    <>
      <SubHeader title="Work back from a target" subline={goal ? goal.title : 'Where you want to be, and what it takes'} backTo={goal ? `/goals/simulate?goal=${goal.id}&action=${params.get('action') ?? 0}` : '/goals'} />
      <div className={s.body}>
        <section className={sim.simResult} aria-live="polite">
          {prayers ? <p className={sim.simLine}>The five prayers aren’t worked out here. Try another unit.</p>
            : !back ? <p className={sim.simLine}>Type where you want to be, and what it takes each time shows here.</p>
              : back.state === 'reached' ? <><p className={sim.simBig}>You’re there already</p><p className={sim.simLine}>You’ve logged that much. Type a bigger number to look further.</p></>
                : back.state === 'nothing-kept' ? <p className={sim.simLine}>Choose how often you’d keep it, and the amount shows here.</p>
                  : back.state === 'no-days' ? <p className={sim.simLine}>{date <= today ? 'Choose a day after today.' : 'There’s no day to do it on before then. Choose another date, or more days.'}</p>
                    : need && (
                      <>
                        <p className={sim.simBig}>About {amountWords(need.amount, each)}</p>
                        <p className={sim.simLine}>{scheduleWords(schedule)}, to reach {books ? amountWords(wanted!, 'books') : amountWords(target, unit)} by about {wholeDate(date)}{own !== null && rate === own ? `, at your own pace of ${keptWords(rate, daily)}` : rate < 1 ? `, if you keep ${keptWords(rate, daily)}` : ''}.</p>
                        {need.amount - need.exact >= 0.05 && <p className={sim.simNote}>Rounded up from {amountWords(need.exact, each)}, so there’s a little room.</p>}
                        <p className={sim.simNote}>{BOOKED_NOTE}</p>
                      </>
                    )}
        </section>

        {need && need.tooMuch && (
          <>
            <h2 className={t.h}>A gentler way there</h2>
            <p className={t.sub}>That’s more than the {amountWords(most!, each)} you’d like to do each time. Any of these would do.</p>
            <ul className={t.list}>
              {need.instead.map((i) => (
                <li key={i.kind}>
                  <button type="button" className={t.pick} onClick={() => instead(i)}>
                    <strong>{i.kind === 'later' ? 'Take longer' : i.kind === 'oftener' ? 'Do it on more days' : 'Aim a little lower'}</strong>
                    <span>{i.kind === 'later' ? `${amountWords(i.amount, each)}, until about ${aboutDate(i.date, today)}`
                      : i.kind === 'oftener' ? `${amountWords(i.amount, each)} ${scheduleWords(i.schedule)}`
                        : `${amountWords(i.amount, each)}, and about ${aboutWords(i.target, each)} by then`}</span>
                  </button>
                </li>
              ))}
              <li><button type="button" className={t.pick} onClick={() => setMost(null)}><strong>Keep it as it is</strong><span>{amountWords(need.amount, each)}</span></button></li>
            </ul>
          </>
        )}

        <NumberField id="back-target" label="Where you want to be" value={wanted} onChange={setWanted}
          help="The whole of it, by your date: 20 books, 5,000 pages, ₦300,000. Beside it, what you’re counting.">
          <input aria-label="What you’re counting" className={s.input} value={unit} maxLength={30} onChange={(e) => setUnit(e.target.value)} />
        </NumberField>
        {books && (
          <NumberField id="back-pages" label="Pages in a book" value={pages} onChange={setPages} max={5000}
            help="About how long your books are. 250 pages is usual. It turns books into pages, so the amount is in pages." />
        )}
        <NumberField id="back-done" label={`Done already${books ? ', in pages' : ''}`} value={typedDone === undefined ? done : typedDone} onChange={setDone}
          help={typedUnit === null && line ? 'What you’ve logged since 1 January in this goal. Change it if you count from another day.' : 'What you’ve done toward it so far. Leave it at 0 to start from nothing.'} />

        <FieldHelp label={<label className={s.label} htmlFor="back-date">By when</label>} help="The day you’d like to be there by. Up to ten years ahead." about="the date" />
        <input id="back-date" className={s.input} type="date" min={from} max={limit} value={date} onChange={(e) => { if (e.target.value) setDate(e.target.value > limit ? limit : e.target.value); }} />

        <HowOften value={schedule} onChange={setHow} />

        <KeepPicker id="back-keep" label="How often you’d keep it" keep={rate} own={own} onKeep={setChosen} />
        <p className={s.help} style={{ marginTop: 14 }}>80% is WMT’s mark. Moving this changes nothing in your goals.</p>

        <NumberField id="back-most" label="The most you’d do each time" value={most} onChange={setMost} step={stepFor(each, most ?? 1)}
          help="Leave it empty if you don’t mind. With a number here, you’ll see other ways there when it takes more than that." />

        {marks.length > 0 && (
          <>
            <h2 className={t.h}>On the way</h2>
            <p className={t.sub}>These dates are estimates.</p>
            <Path marks={marks} unit={each} today={today} />
          </>
        )}

        {need && (
          <div className={t.wide}>
            {leads === 'request' && <p className={s.note}>Changing a running action this month is a request to an admin. It opens with this amount filled in.</p>}
            {schedule.kind === 'perWeek' && <p className={s.note}>A goal keeps set days, so {scheduleWords(schedule)} arrives as days you can change.</p>}
            <Button block onClick={() => carryOn(need.amount)}>{same ? 'Apply to my goal' : 'Make this a goal'}</Button>
            <p className={s.help} style={{ marginTop: 10 }}>{same ? 'It opens filled in. Nothing changes until you save or send it.' : 'It opens filled in. Nothing is saved until you tap Save.'}</p>
          </div>
        )}
      </div>
    </>
  );
}

/** The line an action of theirs is in. */
const lineOf = (found: SimLines | undefined, series: string | undefined) => (series ? [...(found?.lines ?? []), ...(found?.asks ?? [])].find((l) => l.counts.some((c) => c.series === series)) : undefined);

/** The end of this year, or of next year when that's under 90 days away. */
function yearOn(today: string): string {
  const end = `${today.slice(0, 4)}-12-31`;
  return daysBetween(today, end) >= 90 ? end : `${Number(today.slice(0, 4)) + 1}-12-31`;
}
