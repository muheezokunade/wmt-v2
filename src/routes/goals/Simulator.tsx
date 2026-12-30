import { lazy, Suspense, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Chip, ChipGroup, SubHeader, ButtonLink } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useProfile } from '../../lib/you';
import { goalWindow, monthStart, useGoals, WEEKDAYS } from '../../lib/goals';
import { project, todayFor, type SimPeriod, type SimSchedule } from '../../lib/simulator/core';
import { outcome, shown, BOOK_PAGES } from '../../lib/simulator/general';
import { applyLeadsTo, savableAmount, simulable } from '../../lib/simulator/simulable';
import { PAUSES_NOTE } from '../../lib/simulator/words';
import { everyWords, keepWords } from '../../lib/simulator/words';
import { goalSimulatorEnabled } from '../../lib/simulator/flag';
import { useReadingRecord } from '../../lib/quranSimRecord';
import s from './Goals.module.css';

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

  const [amount, setAmount] = useState(() => Number(params.get('amount') ?? action?.amount ?? 1) || 1);
  const [unit, setUnit] = useState(() => params.get('unit') ?? goal?.target_unit ?? 'pages');
  const [how, setHow] = useState<How>(() => (params.get('schedule') as How | null) ?? action?.schedule ?? 'daily');
  const [days, setDays] = useState<number[]>(() => action?.days ?? [1, 3, 5]);
  const [times, setTimes] = useState(3);
  const [span, setSpan] = useState<Span>('365');
  const [custom, setCustom] = useState(700);
  const [keep, setKeep] = useState(8);
  const [book, setBook] = useState(BOOK_PAGES);
  // GOAL-SIM 1b: their own place and pace, read only for a Qur'an simulation (the preview passes its own in the address).
  const quranAsked = params.has('quran') || /qur.?an|mushaf|juz|ajza|khatm/i.test(`${goal?.title ?? ''} ${action?.title ?? ''}`);
  const sample = params.has('place');
  const record = useReadingRecord(space.id, auth.user?.id ?? null, quranAsked && !sample);

  if (!goalSimulatorEnabled && !window.location.pathname.startsWith('/dev/')) return null;
  const start = todayFor(today, profile.data?.time_zone);
  const schedule: SimSchedule = how === 'days' ? { kind: 'days', days } : how === 'perWeek' ? { kind: 'perWeek', times } : { kind: how };
  const period: SimPeriod = span === '365' ? { kind: 'calendar', unit: 'year', count: 1 } : span === '1825' ? { kind: 'calendar', unit: 'year', count: 5 }
    : span === '90' ? { kind: 'calendar', unit: 'month', count: 3 } : { kind: 'days', count: span === 'custom' ? custom : Number(span) };
  const r = project({ amount, schedule, start, period }, keep / 10);
  // Qur'an reading has its own extension (1b): never books, never a second sum.
  const quran = /qur.?an|mushaf|juz|ajza|khatm/i.test(`${goal?.title ?? ''} ${action?.title ?? ''} ${unit}`);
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
        <section className={sim.simResult} aria-live="polite">
          <p className={sim.simBig}>About {shown(r.total)} {unit}</p>
          <p className={sim.simLine}>{spanWords} if you keep {keepWords(keep / 10)}.</p>
          {keep < 10 && <p className={sim.simLine}>{shown(r.totalIfAll)} if you keep {everyWords(how === 'daily')}.</p>}
          {real && <p className={sim.simNote}>That’s about {real.text}.</p>}
          {/* Claude 4's read, smaller point; the Reviewer's words. */}
          <p className={sim.simNote}>{PAUSES_NOTE}</p>
        </section>

        <label className={s.label} htmlFor="sim-keep">How often you keep it</label>
        <input id="sim-keep" className={sim.simSlider} type="range" min={0} max={10} step={1} value={keep}
          aria-valuetext={keepWords(keep / 10)} onChange={(e) => setKeep(Number(e.target.value))} />
        <div className={sim.simKeeps} role="radiogroup" aria-label="How often you keep it, quick choices">
          {KEEPS.map((k) => (
            <Chip key={k} mode="radio" selected={keep === k} className={sim.simKeep} onClick={() => setKeep(k)}>{k * 10}%</Chip>
          ))}
        </div>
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
            {leads === 'request' && <p className={s.note}>Changing a running action this month is a request to an admin. It opens with this amount filled in.</p>}
            {/* Claude 4's read, 1: the amount arrives filled in; nothing saves until Save, or the request is sent. */}
            <Button block onClick={() => navigate(leads === 'request' ? `/goals/${goal.id}/change/${action.id}?month=${goal.month}` : `/goals/${goal.id}/edit`,
              { state: { simulated: { actionId: action.id, amount: save.amount } } })}>Apply to my goal</Button>
          </div>
        )}
        {!goal && <ButtonLink to="/goals" variant="secondary" block>Back to Goals</ButtonLink>}
      </div>
    </>
  );
}
