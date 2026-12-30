import { lazy, Suspense, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Chip, ChipGroup, SubHeader, ButtonLink } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useProfile } from '../../lib/you';
import { goalWindow, monthStart, useGoals, WEEKDAYS } from '../../lib/goals';
import { project, todayFor, type SimPeriod, type SimSchedule, type SimSpan } from '../../lib/simulator/core';
import { outcome, shown, BOOK_PAGES } from '../../lib/simulator/general';
import { applyLeadsTo, savableAmount, simulable } from '../../lib/simulator/simulable';
import { BOOKED_NOTE, PAUSES_NOTE } from '../../lib/simulator/words';
import { aboutWords, everyWords, keepWords, keptWords } from '../../lib/simulator/words';
import { goalSimulatorEnabled } from '../../lib/simulator/flag';
import { activityOf } from '../../lib/simulator/activity';
import { useGoalSimLines } from '../../lib/goalSimRecord';
import { savedSchedule, type Simulated } from '../../lib/simulator/handover';
import type { SimLine } from '../../lib/simulator/projection';
import { useReadingRecord } from '../../lib/quranSimRecord';
import s from './Goals.module.css';

/** GOAL-SIM 2: left out of the build while either switch is off. */
const TWO = import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true';
const SimulatorMore = TWO ? lazy(() => import('./SimulatorMore').then((m) => ({ default: m.SimulatorMore }))) : null;
const KeepPicker = TWO ? lazy(() => import('./KeepPicker').then((m) => ({ default: m.KeepPicker }))) : null;
/** GOAL-SIM 3: left out of the build while any of the three switches is off. */
const KeepHeading = import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_3 === 'true'
  ? lazy(() => import('./HeadingParts').then((m) => ({ default: m.KeepHeading }))) : null;
const QuranSimulator = lazy(() => import('./QuranSimulator').then((m) => ({ default: m.QuranSimulator })));
import sim from './Simulator.module.css';

/**
 * GOAL-SIM 1a (Reviewer #830 c790, 01:02): "Simulate my future". It explores and writes nothing: "Apply to my goal" opens
 * the usual editor with the numbers filled in, where the edit window and the change request work as always. Behind
 * VITE_GOAL_SIMULATOR, off. Loaded on its own, so Today carries none of it.
 */
type How = 'daily' | 'weekdays' | 'days' | 'perWeek';
type Span = '30' | '90' | '365' | '1825' | 'custom';
const SPANS: ReadonlyArray<{ id: Span; name: string }> = [
  { id: '30', name: '30 days' }, { id: '90', name: '3 months' }, { id: '365', name: 'A year' }, { id: '1825', name: '5 years' }, { id: 'custom', name: 'Other' },
];
const KEEPS = [5, 6, 8, 9, 10];

export function Component() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const space = useSpace();
  const auth = useAuth();
  const profile = useProfile(auth.user?.id ?? null);
  const today = new Date();
  const goals = useGoals(space.id, auth.user?.id ?? null, monthStart(today));
  const goal = goals.data?.find((g) => g.id === params.get('goal'));
  // Goals' actions never carry `builtin`: the five built-in prayers aren't goal actions (src/lib/goals.ts reads no such
  // column), so the title is all there is. One list, numbered the same way for ?action= and for the screen.
  const action = goal?.actions.filter((a) => simulable({ title: a.title }))[Number(params.get('action') ?? 0)];

  // Opened straight from its address, the goal arrives after the page: what they haven't changed follows it.
  const [typedAmount, setAmount] = useState<number | null>(() => Number(params.get('amount')) || null);
  const amount = typedAmount ?? action?.amount ?? 1;
  const [typedUnit, setUnit] = useState<string | null>(() => params.get('unit'));
  const [typedHow, setHow] = useState<How | null>(() => params.get('schedule') as How | null);
  const how = typedHow ?? action?.schedule ?? 'daily';
  const [typedDays, setDays] = useState<number[] | null>(null);
  const days = typedDays ?? action?.days ?? [1, 3, 5];
  const [times, setTimes] = useState(3);
  const [span, setSpan] = useState<Span>('365');
  const [custom, setCustom] = useState(700);
  const [chosen, setChosen] = useState<number | null>(null);
  const [book, setBook] = useState(BOOK_PAGES);
  // GOAL-SIM 1b: their own place and pace, read only for a Qur'an simulation (the preview passes its own in the address).
  // GOAL-SIM 2: memorising, revising, listening and studying aren't reading, so they have the plain view, with their own words.
  const activity = TWO && action && goal ? activityOf(action, goal) : null;
  const otherQuran = activity !== null && activity !== 'general' && activity !== 'quran-reading';
  const quranAsked = params.has('quran') || (!otherQuran && /qur.?an|mushaf|juz|ajza|khatm/i.test(`${goal?.title ?? ''} ${action?.title ?? ''}`));
  const sample = params.has('place');
  const record = useReadingRecord(space.id, auth.user?.id ?? null, quranAsked && !sample);
  // GOAL-SIM 2: their own pace, for a goal of theirs. Read once as the page opens; nothing is read while they move a control.
  const start = todayFor(today, profile.data?.time_zone);
  const lines = useGoalSimLines(space.id, auth.user?.id ?? null, start, TWO && !quranAsked && !goals.isLoading && !profile.isLoading);
  const theirs = action?.series_id ? [...(lines.data?.lines ?? []), ...(lines.data?.asks ?? [])].find((l) => l.counts.some((c) => c.series === action.series_id)) : undefined;
  const own = theirs?.ownRate ?? null;
  const keep = chosen ?? own ?? 0.8;
  const unit = typedUnit ?? theirs?.unit ?? goal?.target_unit ?? 'pages';

  if (!goalSimulatorEnabled && !window.location.pathname.startsWith('/dev/')) return null;
  const schedule: SimSchedule = how === 'days' ? { kind: 'days', days } : how === 'perWeek' ? { kind: 'perWeek', times } : { kind: how };
  const period: SimPeriod = span === '365' ? { kind: 'calendar', unit: 'year', count: 1 } : span === '1825' ? { kind: 'calendar', unit: 'year', count: 5 }
    : span === '90' ? { kind: 'calendar', unit: 'month', count: 3 } : { kind: 'days', count: span === 'custom' ? custom : Number(span) };
  const pauses = [...(lines.data?.off ?? []), ...(theirs?.offFor?.[action?.series_id ?? ''] ?? [])];
  const r = project({ amount, schedule, start, period, pauses }, keep);
  // Qur'an reading has its own extension (1b): never books, never a second sum.
  const quran = !otherQuran && /qur.?an|mushaf|juz|ajza|khatm/i.test(`${goal?.title ?? ''} ${action?.title ?? ''} ${unit}`);
  const real = quran ? null : outcome(r.total, unit, { bookPages: book });
  const spanWords = span === '365' ? 'in a year' : span === '1825' ? 'in five years' : span === '90' ? 'in three months' : `in ${shown(r.days)} days`;
  const save = savableAmount(amount);
  const leads = action ? applyLeadsTo({ existingAction: true, canChangeGoal: goalWindow(today).open }) : 'save';

  // GOAL-SIM 1b: Qur'an reading has its own view, loaded only then.
  if (quran || params.has('quran')) {
    return (
      <>
        <SubHeader title="Simulate my reading" subline={goal ? goal.title : 'The Qur’an, if you keep this going'} backTo={goal ? '/goals' : '/quran'} />
        <div className={s.body}>
          <Suspense fallback={<div aria-busy="true" style={{ minHeight: 320 }} />}>
            {sample
              ? <QuranSimulator start={start} place={Number(params.get('place') ?? 0)} pace={params.get('pace') ? Number(params.get('pace')) : null} />
              : record.data
                ? <QuranSimulator start={record.data.today} place={record.data.place} pace={record.data.pace} />
                : record.isError
                  ? <QuranSimulator start={start} place={0} pace={null} unread />
                  : <div aria-busy="true" style={{ minHeight: 320 }}><p role="status" className={s.help}>Getting your reading…</p></div>}
          </Suspense>
        </div>
      </>
    );
  }

  return (
    <>
      <SubHeader title="Simulate my future" subline={goal ? goal.title : 'If you keep this going'} backTo={goal ? '/goals' : '/goals/new'} />
      <div className={s.body}>
        {KeepHeading && <Suspense fallback={null}><KeepHeading found={lines.data} today={start} /></Suspense>}
        <section className={sim.simResult} aria-live="polite">
          <p className={sim.simBig}>About {TWO ? aboutWords(r.total, unit) : <>{shown(r.total)} {unit}</>}</p>
          <p className={sim.simLine}>{spanWords} {own !== null && keep === own ? <>at your own pace, {keptWords(keep, how === 'daily')}.</> : <>if you keep {TWO ? keptWords(keep, how === 'daily') : keepWords(keep)}.</>}</p>
          {keep < 1 && <p className={sim.simLine}>{TWO ? aboutWords(r.totalIfAll, unit) : shown(r.totalIfAll)} if you keep {everyWords(how === 'daily')}.</p>}
          {real && <p className={sim.simNote}>That’s about {real.text}.</p>}
          {/* Claude 4's read, smaller point; the Reviewer's words. */}
          <p className={sim.simNote}>{TWO ? BOOKED_NOTE : PAUSES_NOTE}</p>
        </section>

        {KeepPicker ? (
          <Suspense fallback={<div style={{ minHeight: 150 }} />}>
            <KeepPicker id="sim-keep" label="How often you keep it" keep={keep} own={own} onKeep={setChosen} />
          </Suspense>
        ) : (
          <>
            <label className={s.label} htmlFor="sim-keep">How often you keep it</label>
            <input id="sim-keep" className={sim.simSlider} type="range" min={0} max={10} step={1} value={Math.round(keep * 10)}
              aria-valuetext={keepWords(keep)} onChange={(e) => setChosen(Number(e.target.value) / 10)} />
            <div className={sim.simKeeps} role="radiogroup" aria-label="How often you keep it, quick choices">
              {KEEPS.map((k) => (
                <Chip key={k} mode="radio" selected={keep === k / 10} className={sim.simKeep} onClick={() => setChosen(k / 10)}>{k * 10}%</Chip>
              ))}
            </div>
          </>
        )}
        <p className={s.help} style={{ marginTop: 14 }}>80% is WMT’s mark. Moving this changes nothing in your goals.</p>

        <label className={s.label} htmlFor="sim-amount">Each time</label>
        <div className={s.amount}>
          <input id="sim-amount" className={s.input} inputMode="decimal" type="number" min={0} step={0.5} value={amount}
            onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))} />
          <input aria-label="Unit" className={s.input} value={unit} maxLength={30} onChange={(e) => setUnit(e.target.value)} />
        </div>

        <span className={s.label}>How often</span>
        <ChipGroup label="How often" single>
          {(['daily', 'weekdays', 'days', 'perWeek'] as const).map((h) => (
            <Chip key={h} mode="radio" selected={how === h} onClick={() => setHow(h)}>
              {h === 'daily' ? 'Daily' : h === 'weekdays' ? 'Weekdays' : h === 'days' ? 'Choose days' : 'Times a week'}
            </Chip>
          ))}
        </ChipGroup>
        {how === 'days' && (
          <div className={s.days} role="group" aria-label="Days">
            {WEEKDAYS.map((d, i) => (
              <Chip key={d} selected={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}>{d}</Chip>
            ))}
          </div>
        )}
        {how === 'perWeek' && (
          <input aria-label="Times a week" className={s.input} type="number" min={1} max={7} value={times} onChange={(e) => setTimes(Math.min(7, Math.max(1, Number(e.target.value) || 1)))} />
        )}

        <span className={s.label}>How far ahead</span>
        <ChipGroup label="How far ahead" single>
          {SPANS.map((o) => <Chip key={o.id} mode="radio" selected={span === o.id} onClick={() => setSpan(o.id)}>{o.name}</Chip>)}
        </ChipGroup>
        {span === 'custom' && (
          <input aria-label="Days ahead" className={s.input} type="number" min={1} max={36_525} value={custom} onChange={(e) => setCustom(Math.max(1, Number(e.target.value) || 1))} />
        )}

        {!quran && unit.trim().toLowerCase().startsWith('page') && (
          <>
            <label className={s.label} htmlFor="sim-book">Pages in a book</label>
            <input id="sim-book" className={s.input} type="number" min={20} max={2000} value={book} onChange={(e) => setBook(Number(e.target.value) || BOOK_PAGES)} />
          </>
        )}

        {goal && action && (
          <div style={{ marginTop: 20 }}>
            {!save.exact && <p className={s.note}>Your goal saves whole numbers from 1 to 1,000,000, so this would be {save.amount} each time.</p>}
            {TWO && how === 'perWeek' && <p className={s.note}>Your goal keeps set days, so {times} times a week arrives as days you can change.</p>}
            {leads === 'request' && <p className={s.note}>Changing a running action this month is a request to an admin. It opens with this amount filled in.</p>}
            {/* Claude 4's read, 1: the amount arrives filled in; nothing saves until Save, or the request is sent. */}
            <Button block onClick={() => navigate(leads === 'request' ? `/goals/${goal.id}/change/${action.id}?month=${goal.month}` : `/goals/${goal.id}/edit`,
              { state: { simulated: { actionId: action.id, amount: save.amount, ...(TWO ? savedSchedule(schedule) : {}) } satisfies Simulated } })}>Apply to my goal</Button>
          </div>
        )}
        {!goal && <ButtonLink to="/goals" variant="secondary" block>Back to Goals</ButtonLink>}
        {SimulatorMore && (
          <Suspense fallback={null}>
            <SimulatorMore now={{ amount, schedule }} unit={unit} start={start} pauses={pauses} end={r.end} spanWords={spanWords} keep={keep} own={own}
              line={lineNow(theirs, action?.series_id, { amount, schedule, unit }, start, pauses)}
              onChoose={(c) => {
                setAmount(c.amount);
                setHow(c.schedule.kind);
                if (c.schedule.kind === 'perWeek') setTimes(c.schedule.times);
                window.scrollTo({ top: 0 });
              }}
              back={goal && action ? `/goals/simulate/target?goal=${goal.id}&action=${params.get('action') ?? 0}` : `/goals/simulate/target?unit=${encodeURIComponent(unit)}`} />
          </Suspense>
        )}
      </div>
    </>
  );
}

/** The goal's own line with what's tried here in place of this action, or a line of its own when it isn't one of theirs. */
function lineNow(theirs: SimLine | undefined, series: string | undefined, now: { amount: number; schedule: SimSchedule; unit: string }, today: string, off: readonly SimSpan[]): SimLine {
  const { unit, ...how } = now;
  if (theirs && theirs.unit === unit) return { ...theirs, counts: theirs.counts.map((c) => (c.series === series ? { ...c, ...how } : c)) };
  return { key: 'tried', goal: null, activity: 'general', unit, recorded: { amount: 0, from: today }, ownRate: null, off, counts: [{ series: '', title: '', ...how }] };
}
