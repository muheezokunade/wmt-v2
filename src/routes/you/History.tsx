import { useEffect, useRef, useState, type RefObject } from 'react';
import { useSpace } from '../../app/space';
import { Button, Hero, ScreenSkeleton, SubHeader, skyEnd } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useMyDay } from '../../lib/today';
import {
  calendarOf, dayName, insightsOf, MARK_WORD, monthName, totalsByMonth, useMyHistory,
  type CalendarMonth, type Mark,
} from '../../lib/history';
import { count } from '../../lib/shop';
import s from './History.module.css';

const SHOWN_MONTHS = 3;
const LEGEND: Mark[] = ['on_track', 'missed', 'free', 'leave', 'slept_off'];
const WEEK_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const NOT_COUNTED = 'Not counted';
const days = (n: number) => `${count(n)} ${n === 1 ? 'day' : 'days'}`;

/**
 * /you/history (FINISH-YOU): every day since she joined. Her on-track share, streaks, perfect days, her best and
 * hardest weekday, XP and coins by month, and a calendar of every closed day. A member who moved to v2
 * sees her old days too: they're in the same tables.
 */
export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const history = useMyHistory(space.id, userId);
  // M-46: the calendar runs to today, which is ringed: her day, in her group's time zone, from the day engine.
  const today = useMyDay(space.id, userId).data?.day;
  const [allMonths, setAllMonths] = useState(false);
  // The button goes once it's pressed: the focus goes on to the first month it brought.
  const firstNew = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (allMonths) firstNew.current?.focus({ preventScroll: true }); }, [allMonths]);
  const data = history.data;
  // DAY-ONE: the days before her first close too, with nothing to do.
  const started = Boolean(data?.days.some((d) => d.status !== 'no_tasks'));

  return (
    <>
      <SubHeader title="History and insights" subline="Every day since you joined" backTo="/you" />
      {history.isPending && <div className={s.body}><ScreenSkeleton label="Loading your history" rows={4} /></div>}
      {history.isError && !data && (
        <div className={s.body}>
          <p role="alert">We couldn’t load your history. Check your connection and try again.</p>
          <Button variant="secondary" disabled={history.isFetching} onClick={() => void history.refetch()}>Try again</Button>
        </div>
      )}
      {data && !started && (
        <div className={s.body}>
          <p data-sky-end="" ref={skyEnd} className={s.empty}>Your history starts once your first day closes.</p>
        </div>
      )}
      {data && started && (() => {
        const insight = insightsOf(data.days);
        const months = calendarOf(data.days, data.sleptOff, today);
        const totals = totalsByMonth(data.xp, data.coins);
        const shown = allMonths ? months : months.slice(0, SHOWN_MONTHS);
        return (
          <>
            <Hero sky tint="today" label="ON TRACK" value={insight.onTrackPct ?? 0} unit="%"
              line={insight.since ? `${count(insight.onTrack)} of ${days(insight.counted)} counted, since ${dayName(insight.since)}` : undefined} />
            <div className={s.body}>
              {/* N-83: one rounded strip, the number large and its unit in the label. */}
              <dl className={s.facts}>
                <div><dt>Current streak (days)</dt><dd>{count(data.streak)}</dd></div>
                <div><dt>Best streak (days)</dt><dd>{count(Math.max(data.bestStreak, data.streak))}</dd></div>
                <div><dt>Perfect days</dt><dd>{count(insight.perfect)}</dd></div>
                <div><dt>Missed days</dt><dd>{count(insight.missed)}</dd></div>
              </dl>
              {(insight.bestWeekday || insight.hardestWeekday) && (
                <dl className={s.weekdays}>
                  {insight.bestWeekday && <div><dt>Best weekday</dt><dd>{insight.bestWeekday}</dd></div>}
                  {insight.hardestWeekday && <div><dt>Hardest weekday</dt><dd>{insight.hardestWeekday}</dd></div>}
                </dl>
              )}

              {totals.length > 0 && (
                <section aria-labelledby="by-month">
                  <h2 id="by-month" className={s.h2}>By month</h2>
                  <table className={s.totals}>
                    <thead><tr><th scope="col">Month</th><th scope="col">XP</th><th scope="col">Coins earned</th><th scope="col">Coins spent</th></tr></thead>
                    <tbody>
                      {totals.map((t) => (
                        <tr key={t.month}>
                          <th scope="row">{monthName(t.month)}</th>
                          <td>{count(t.xp)}</td>
                          <td>{t.earned ? `+${count(t.earned)}` : '0'}</td>
                          <td>{t.spent ? `−${count(t.spent)}` : '0'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              <section aria-labelledby="calendar">
                <h2 id="calendar" className={s.h2}>Every day</h2>
                <ul className={s.legend} aria-label="What the colours mean">
                  {LEGEND.map((m) => <li key={m}><span className={`${s.dot} ${s[m]}`} aria-hidden="true" />{MARK_WORD[m]}</li>)}
                  {/* M-46: a past day with no closed day isn't blank any more, and today is ringed. */}
                  <li><span className={`${s.dot} ${s.uncounted}`} aria-hidden="true" />{NOT_COUNTED}</li>
                  <li><span className={`${s.dot} ${s.today}`} aria-hidden="true" />Today</li>
                </ul>
                {shown.map((m, i) => <Month key={m.month} month={m} heading={i === SHOWN_MONTHS ? firstNew : undefined} />)}
                {!allMonths && months.length > SHOWN_MONTHS && (
                  <Button variant="secondary" block className={s.more} onClick={() => setAllMonths(true)}>
                    Show {months.length - SHOWN_MONTHS} earlier {months.length - SHOWN_MONTHS === 1 ? 'month' : 'months'}
                  </Button>
                )}
              </section>
            </div>
          </>
        );
      })()}
    </>
  );
}

function Month({ month, heading }: { month: CalendarMonth; heading?: RefObject<HTMLHeadingElement> }) {
  const title = monthName(month.month);
  return (
    <div className={s.month}>
      <h3 ref={heading} tabIndex={heading ? -1 : undefined} className={s.monthName}>{title}</h3>
      <div className={s.grid} role="list" aria-label={title}>
        {WEEK_LETTERS.map((l, i) => <span key={i} className={s.weekday} aria-hidden="true">{l}</span>)}
        {Array.from({ length: month.lead }, (_, i) => <span key={`lead-${i}`} aria-hidden="true" />)}
        {month.days.map((d) => (
          <span key={d.day} role="listitem" data-mark={d.mark ?? (d.uncounted ? 'uncounted' : d.closing ? 'closing' : 'none')}
            aria-current={d.today ? 'date' : undefined}
            className={`${s.cell} ${d.mark ? s[d.mark] : d.uncounted ? s.uncounted : s.none} ${d.today ? s.today : ''}`}
            aria-label={`${dayName(d.day)}: ${d.today ? 'today, still open' : d.mark ? MARK_WORD[d.mark] : d.closing ? 'not closed yet' : d.uncounted ? NOT_COUNTED.toLowerCase() : 'no day closed'}`}>
            {Number(d.day.slice(8))}
          </span>
        ))}
      </div>
    </div>
  );
}
