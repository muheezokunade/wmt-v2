import { notLoaded } from '../../lib/loaded';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ButtonLink, FieldHelp, GoalRing, ScreenSkeleton, SegmentedControl, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { aimLine, saveWeeklyReview, useWeeklyReview, weekLabel, weekLine, weeklyReviewKey, type WeekGoal } from '../../lib/weeklyReview';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import s from './Goals.module.css';

type Choice = { mode: 'keep' | 'aim'; days: number };
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * G-WR: the weekly goals review (Claude 5's plan, 17 Dec; Muheez, 18 Dec). About two minutes: each
 * goal's week (days planned, days done, the %), keep it or set an aim of days for next week (the
 * goal itself changes only at month end, DEC-29), and one question. 25 XP once a week. Open on
 * Sunday until Monday's lock. Private to the member.
 */
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const queryClient = useQueryClient();
  const wr = useWeeklyReview(space.id, userId);
  const r = wr.data;
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [reflection, setReflection] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const review = r?.enabled ? r.review : null;
  const goals: WeekGoal[] = r?.enabled ? r.goals : [];
  useEffect(() => {
    if (!r?.enabled) return;
    setChoices(Object.fromEntries(r.goals.map((g) => [g.id, g.next_aim ? { mode: 'aim', days: g.next_aim } : { mode: 'keep', days: Math.max(1, Math.min(7, g.planned || 3)) }])));
    setReflection(r.review?.reflection ?? '');
  }, [r]);

  async function save() {
    if (!r?.enabled) return;
    setBusy(true);
    setNotice(null);
    try {
      const aims = goals.flatMap((g) => (choices[g.id]?.mode === 'aim' ? [{ goal_id: g.id, days: choices[g.id]!.days }] : []));
      const xp = await saveWeeklyReview(space.id, r.week, aims, reflection);
      setNotice(xp > 0 ? `Saved. +${xp} XP for your weekly review.` : 'Saved.');
      if (userId) void queryClient.invalidateQueries({ queryKey: weeklyReviewKey(space.id, userId) });
      // Its XP can earn a belt, so Today reads both again (as the month review does).
      if (xp > 0) for (const queryKey of [['my-day', space.id], ['my-belt', space.id]]) void queryClient.invalidateQueries({ queryKey });
    } catch (err) {
      const message = String((err as { message?: string }).message ?? '');
      setNotice(message.includes('not_open') ? 'This week’s review has closed. The next one opens on Sunday.'
        : message.includes('weekly_review_off') ? 'The weekly review isn’t open yet.'
        : "We couldn't save it. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title="Weekly review" subline={r?.enabled ? weekLabel(r.week) : undefined} backTo="/goals" />
      <div className={s.body}>
        {!r ? (
          notLoaded(wr) ? <LoadError what="your week" reads={[wr]} /> : <ScreenSkeleton label="Loading your week" rows={4} />
        ) : !r.enabled ? (
          <>
            <p className={s.empty}>The weekly review isn&apos;t open yet.</p>
            <ButtonLink to="/goals" block>Back to Goals</ButtonLink>
          </>
        ) : (
          <>
            {/* Muheez (18 Dec): say it's private, so members feel safe being honest. */}
            <p className={s.weekPrivate}>Only you can see this. Not your family, your buddy or admins.</p>
            {!r.open && (
              <p className={s.weekNote} role="status">
                Your weekly review opens on Sunday. Here&apos;s your week so far.
              </p>
            )}
            {goals.length === 0 && <p className={s.empty}>You have no goals this week. Add one from Goals.</p>}
            <ul className={s.weekGoals}>
              {goals.map((g) => {
                const c = choices[g.id] ?? { mode: 'keep', days: 3 };
                const aim = aimLine(g);
                return (
                  <li key={g.id} className={s.weekGoal}>
                    <div className={s.goalHead} style={{ cursor: 'default' }}>
                      <GoalRing percent={g.pct ?? 0} pillar={g.pillar} label={g.title} />
                      <span className={s.goalText}>
                        <span className={s.goalTitle}>{g.title}</span>
                        <span className={s.goalSub}>{weekLine(g)}</span>
                        {aim && <span className={s.goalSub}>{aim}</span>}
                      </span>
                    </div>
                    {r.open && (
                      <div className={s.weekChoice}>
                        <SegmentedControl
                          label={`Next week, ${g.title}`}
                          options={[{ id: 'keep', name: 'Keep it' }, { id: 'aim', name: 'Set an aim' }]}
                          value={c.mode}
                          onChange={(mode) => setChoices((all) => ({ ...all, [g.id]: { ...c, mode } }))}
                        />
                        {c.mode === 'aim' && (
                          <label className={s.weekAim}>
                            <span>Aim for</span>
                            <select
                              className={s.input}
                              value={c.days}
                              aria-label={`Days to aim for next week, ${g.title}`}
                              onChange={(e) => setChoices((all) => ({ ...all, [g.id]: { ...c, days: Number(e.target.value) } }))}
                            >
                              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                            </select>
                            <span>{c.days === 1 ? 'day next week' : 'days next week'}</span>
                          </label>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {r.open && (
              <>
                <FieldHelp label={<p className={s.empty}>An aim is for next week only. Your goal and its target can change at month end.</p>} about="Keep it or set an aim"
                  help="Keep it carries each goal into next week as it is. Set an aim picks how many days, 1 to 7, you'll aim for next week. Saving your review gives 25 XP, once a week. The review opens on Sunday." />
                <div className={s.helpRow}>
                  <FieldHelp label={<label className={`${s.label} ${s.inHelp}`} htmlFor="wr-reflection">What will you do differently next week?</label>}
                    help="A line or two for yourself. Only you see it: not your family, your buddy or admins. Your month review shows it to you again." />
                </div>
                <LongText id="wr-reflection" className={s.input} rows={3} value={reflection} onChange={(e) => setReflection(e.target.value)} />
                <div className={s.reviewActions}>
                  <Button block disabled={busy || overLong(reflection) > 0} onClick={() => void save()}>
                    {busy ? 'Saving…' : review ? 'Save changes' : 'Save my review'}
                  </Button>
                </div>
              </>
            )}
            {notice && (
              <p className={s.empty} role="status">
                {notice}
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}
