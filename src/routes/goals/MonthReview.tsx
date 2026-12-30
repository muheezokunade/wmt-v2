import { notLoaded } from '../../lib/loaded';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, FieldHelp, GoalRing, Hero, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useTick } from '../../lib/motion';
import { useSpace } from '../../app/space';
import { apartOn, usePrayersApartFrom } from '../../lib/prayersApartDay';
import { useProfile } from '../../lib/you';
import { useAuth } from '../../lib/auth';
import { monthName, withCommas } from '../../lib/goals';
import { useMustRule } from '../../lib/today';
import { lateFirstMonth, useMyFirstDay, tooFewDays, count, monthFromParam, monthLabel, monthRecapKey, onTrackMeans, saveMonthReview, useMonthRecap } from '../../lib/monthReview';
import { isoDate } from '../../lib/goals';
import { useShareCard } from '../../components/useShareCard';
import { lastOfMonth, myDays } from '../../lib/cardData';
import { monthCard } from '../../lib/shareCard';
import { weekLabel } from '../../lib/weeklyReview';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './Goals.module.css';

/** GOAL-SIM 3: left out of the build while any of the three switches is off. */
const MonthHeading = import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_3 === 'true'
  ? lazy(() => import('./HeadingParts').then((m) => ({ default: m.MonthHeading }))) : null;

/**
 * G-13: Month review (07 C7 step 3; DEC-11): the month's days on track, each goal HIT (80% of its
 * target or more) or MISSED, three questions, Save review and Share. Open from the last 3 days of
 * the month; saved by the 3rd of the next it earns the month-review XP. Share my month makes
 * a card (CARD-02).
 */
export function Component() {
  const { month: param = '' } = useParams();
  // "2026-11" or any day in the month opens the month (its first day); anything else isn't a month.
  const asked = monthFromParam(param);
  const month = asked ?? '';
  const space = useSpace();
  const mustRule = useMustRule(space.id).data ?? true;
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  // SAYS-OTHERWISE 4: a month from the prayers' start date is described by the new rule; a sister's by words that stay
  // true on her excused days.
  const apartFrom = usePrayersApartFrom(space.id).data;
  const sister = useProfile(userId).data?.gender === 'sister';
  const queryClient = useQueryClient();
  const recap = useMonthRecap(space.id, userId, asked);
  const firstDay = useMyFirstDay(space.id, userId ?? undefined);
  const r = firstDay.isLoading ? undefined : recap.data;
  const [worked, setWorked] = useState('');
  const [fellShort, setFellShort] = useState('');
  const [change, setChange] = useState('');
  const [step, setStep] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { share, sheet } = useShareCard();
  // UI-MOTION: Save review shows its own progress, then a tick.
  const tick = useTick();

  useEffect(() => {
    if (r?.review) {
      setWorked(r.review.worked ?? '');
      setFellShort(r.review.fell_short ?? '');
      setChange(r.review.change ?? '');
    }
  }, [r?.review]);

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const onTime = await saveMonthReview(space.id, month, { worked, fellShort, change });
      setNotice(onTime ? 'Saved. +50 XP for your month review.' : 'Saved.');
      tick.flash();
      if (userId) void queryClient.invalidateQueries({ queryKey: monthRecapKey(space.id, userId, month) });
      // G-04: its XP can earn a belt, so Today reads both again.
      if (onTime) for (const queryKey of [['my-day', space.id], ['my-belt', space.id]]) void queryClient.invalidateQueries({ queryKey });
    } catch (err) {
      setNotice(String((err as { message?: string }).message ?? '').includes('too_early')
        ? 'Your review opens 3 days before the month ends.'
        : "We couldn't save it. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const asking = [
    { id: 'mr-worked', label: 'What worked this month?', example: 'e.g. Praying Fajr before I touched my phone', value: worked, set: setWorked },
    { id: 'mr-short', label: 'Where did you fall short, and why?', example: 'e.g. I skipped evenings because I got home late', value: fellShort, set: setFellShort },
    { id: 'mr-change', label: "One thing you'll change next month", example: 'e.g. Read after Asr, not before bed', value: change, set: setChange },
  ][step]!;
  function go(to: number) {
    setNotice(null);
    flushSync(() => setStep(to));
    field.current?.focus();
  }

  const noDays = r?.days_counted === 0;
  // TEN-DAYS: a perfect first day isn't "0 of 3 goals hit" and three goals "Missed".
  const early = Boolean(r?.ready && r.days_counted > 0 && tooFewDays(r))
    // FIRST-MONTH: nor in the month they joined after the 25th of. Its targets were for the whole month.
    || Boolean(r && firstDay.isSuccess && lateFirstMonth(month, firstDay.data, isoDate(new Date())));
  const hit = r?.goals.filter((g) => g.hit).length ?? 0;
  if (asked && asked !== param) return <Navigate to={`/goals/review/${asked}`} replace />;
  if (!asked) {
    return (
      <>
        <SubHeader title="Month review" backTo="/goals" />
        <div className={s.body}>
          <p className={s.empty} role="alert">
            That link doesn&apos;t point to a month. Open your month review from Goals.
          </p>
        </div>
      </>
    );
  }
  return (
    <>
      <SubHeader title="Month review" subline={month ? monthLabel(month) : ''} backTo="/goals" />
      <div className={s.body}>
        {!r ? (
          notLoaded(recap) ? <LoadError what="your month" reads={[recap]} /> : <ScreenSkeleton label="Loading your month" rows={4} />
        ) : (
          <>
            {noDays ? (
              <p className={s.empty}>{r.goals.length ? `No days counted in ${monthName(month)}${r.ready ? '' : ' yet'}.` : r.ready ? `You had no goals in ${monthName(month)}.` : `You have no goals in ${monthName(month)} yet.`}</p>
            ) : <div className={s.heroBleed}>
              <Hero sky
                label={`${monthLabel(month).toUpperCase()}${r.ready ? '' : ' · SO FAR'}`}
                value={String(r.days_on_track)}
                line={<>
                  <span className={s.recapOf}>of {count(r.days_counted, 'day')} on track</span>
                  {[r.perfect_days ? count(r.perfect_days, 'perfect day') : '', r.goals.length && !early ? `${hit} of ${count(r.goals.length, 'goal')} hit` : ''].filter(Boolean).join(' · ')}
                  {(r.perfect_days > 0 || (r.goals.length > 0 && !early)) && <br />}
                  {onTrackMeans(mustRule, apartOn(apartFrom, month), sister)}
                </>}
                large
              />
            </div>}
            <div>
              {r.goals.map((g) => (
                <div key={g.id} className={s.goalHead} style={{ cursor: 'default' }}>
                  <GoalRing percent={g.pct} pillar={g.pillar} label={g.title} tone={g.hit ? 'hit' : early ? undefined : 'missed'} />
                  <span className={s.goalText}>
                    <span className={s.goalTitle}>
                      {g.title}{(g.hit || !early) && <> <span className={g.hit ? s.hit : s.missed}>{g.hit ? 'Hit' : 'Missed'}</span></>}
                    </span>
                    <span className={s.goalSub}>
                      {withCommas(g.progress)} of {withCommas(g.target)} {g.unit}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            {r.goals.length > 0 && <p className={s.empty}>{early ? `Too few days counted in ${monthName(month)} to score these goals.` : 'A goal counts as hit at 80% of its target.'}</p>}
            {/* G-WR (Muheez, 3 B): the weekly reviews of the month, and what she wrote in them. */}
            {r.weekly && (
              <section className={s.weekly} aria-label="Weekly reviews">
                <p className={s.weeklyCount}>
                  {r.weekly.done} of {r.weekly.of} weekly review{r.weekly.of === 1 ? '' : 's'} done
                </p>
                {r.weekly.answers.length > 0 && (
                  <ul className={s.weeklyAnswers}>
                    {r.weekly.answers.map((a) => (
                      <li key={a.week}>
                        <span className={s.goalSub}>{weekLabel(a.week)}</span>
                        <span><Fold>{a.reflection}</Fold></span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* M-11: one question at a time. What's typed stays while moving between them. */}
            <p className={s.goalSub}>Question {step + 1} of 3</p>
            <div className={s.helpRow}>
              <FieldHelp label={<label className={`${s.label} ${s.inHelp}`} htmlFor={asking.id}>{asking.label}</label>} about="The month's questions"
                help="Three questions, one at a time. What you type stays while you move between them. Only you see your answers. Save your review by the end of the 3rd of next month for its XP." />
            </div>
            <LongText key={asking.id} ref={field} id={asking.id} className={s.input} rows={3} placeholder={asking.example} value={asking.value} onChange={(e) => asking.set(e.target.value)} />
            <div className={s.reviewSteps}>
              <Button variant="secondary" disabled={step === 0 || busy} onClick={() => go(step - 1)}>Previous</Button>
              {step < 2 ? <Button onClick={() => go(step + 1)}>Next</Button>
                : <Button disabled={busy || overLong(worked, fellShort, change) > 0} onClick={() => void save()} progress={tick.done ? 'done' : busy ? 'busy' : undefined}>
                  {busy ? 'Saving…' : 'Save review'}
                </Button>}
            </div>
            <div className={s.reviewActions}>
              {/* CARD-02: the month as a card for WhatsApp status. */}
              {!noDays && <Button
                block
                variant="secondary"
                onClick={() =>
                  share(async () => monthCard(month,
                    { onTrack: r.days_on_track, counted: r.days_counted, perfect: r.perfect_days, hit, goals: early ? 0 : r.goals.length },
                    await myDays(space.id, userId, month, lastOfMonth(month))))
                }
              >
                Share my month
              </Button>}
            </div>
            {notice && (
              <p className={s.empty} role="status">
                {notice}
              </p>
            )}
            {/* Last, so nothing above it moves when it arrives. */}
            {MonthHeading && <Suspense fallback={null}><MonthHeading month={month} /></Suspense>}
          </>
        )}
      </div>
      {sheet}
    </>
  );
}
