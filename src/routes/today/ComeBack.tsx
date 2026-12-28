import { ButtonLink } from '../../components/ui';
import { addDays } from '../../lib/excused';
import type { DayTask } from '../../lib/today';
import s from './ComeBack.module.css';

/** DRAWING ONLY (local): the day after a miss, and the way back to a streak. */
export type ComeBackState = '1' | '2' | 'back' | 'ended';

const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

function Days({ first, now }: { first: string; now: number }) {
  return (
    <ol className={s.days} aria-label={`Day ${now} of 3`}>
      {[1, 2, 3].map((n) => (
        <li key={n} className={`${s.day} ${n < now ? s.kept : n === now ? s.today : ''}`}>
          <span className={s.dot} aria-hidden="true">
            {n < now ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 12.5l4 4 8-9" /></svg> : n}
          </span>
          <span>{n === now ? 'Today' : day(addDays(first, n - 1))}</span>
        </li>
      ))}
    </ol>
  );
}

export function ComeBack({ state, today, start, buddy, note, see }: {
  state: ComeBackState; today: string; start: DayTask | undefined; buddy: string | null; note: { to: string; due: string } | null; see: string | null;
}) {
  if (state === 'back') {
    return (
      <section className={s.card} aria-label="Your streak">
        <h2 className={s.title}>Your streak is back: 15 days</h2>
        <p className={s.text}>You missed a day, then kept the next three. Alhamdulillah.</p>
      </section>
    );
  }
  if (state === 'ended') {
    return (
      <section className={s.card} aria-label="Your streak">
        <h2 className={s.title}>A new streak starts today</h2>
        <p className={s.text}>The 12-day one has ended. Your longest is still 20 days.</p>
        {buddy && <div className={s.actions}><ButtonLink variant="secondary" to="/community">Message {buddy}</ButtonLink></div>}
      </section>
    );
  }
  if (state === '2') {
    return (
      <section className={s.card} aria-label="Your streak">
        <h2 className={s.title}>One good day done. Two to go.</h2>
        <p className={s.text}>Your 12-day streak is waiting.</p>
        <Days first={addDays(today, -1)} now={2} />
      </section>
    );
  }
  return (
    <section className={s.card} aria-label="After a missed day">
      <h2 className={s.title}>Yesterday was missed. Today is yours.</h2>
      <p className={s.text}>You kept 12 of your last 13 days. Keep the next 3 and your 12-day streak comes back.</p>
      <Days first={today} now={1} />
      <p className={s.rule}>A good day: your five prayers and 80% of your actions.</p>
      {start && (
        <div className={s.start}>
          <p className={s.small}>Start with one</p>
          <p className={s.startTitle}>{start.title}</p>
          <p className={s.why}>You wrote: “I want my children to grow up seeing me read.”</p>
        </div>
      )}
      <div className={s.actions}>
        {note && <ButtonLink to={note.to}>Send voice note</ButtonLink>}
        {buddy && <ButtonLink variant="secondary" to="/community">Message {buddy}</ButtonLink>}
      </div>
      <p className={s.foot}>
        {note && <>Your voice note is due by {note.due}. </>}
        {see && <a href={`missed/${see}`}>See what happened</a>}
      </p>
    </section>
  );
}
