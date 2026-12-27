import { useContext, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, TextButton } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { CoachApiContext, type RamadanDays } from '../../lib/coach';
import { monthEnd, monthName, monthStart } from '../../lib/goals';
import { CoachIcon } from './CoachParts';
import g from './Goals.module.css';
import s from './Coach.module.css';

/**
 * COACH-RAMADAN: a plan of small daily actions that starts on 1 Ramadan and ends with Ramadan. The dates come from the database
 * (private.ramadan_periods) and are never sent to the coach. If the moon changes them, the plan moves too.
 */
const on = (iso: string) => new Date(`${iso}T12:00:00`);
const longDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(on(iso)).replace(',', '');
const cellDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(on(iso)).replace(',', '');
/** The month a plan is saved in: the one its first day is in. The database makes the rest of it when that month ends. */
export const ramadanMonth = (days: RamadanDays) => monthStart(on(days.starts));

export function Crescent({ title, children, headingRef, onChange }: {
  title: ReactNode; children: ReactNode; headingRef?: Ref<HTMLHeadingElement>; /** The whole card opens this, and what a screen reader calls it. */ onChange?: { label: string; open: () => void };
}) {
  return (
    <div className={s.night}>
      <div><h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h2><p>{children}</p></div>
      {onChange && <button type="button" className={s.cover} aria-label={onChange.label} onClick={onChange.open} />}
    </div>
  );
}

/** The way in, on the coach's first screen. It's there only from the month Ramadan starts in until its last day. */
export const RamadanRow = ({ days }: { days: RamadanDays }) => (
  <Link to="/goals/coach?ramadan" className={s.row}>
    <span className={s.icon}><CoachIcon name="moon" /></span>
    <span><strong>Plan for Ramadan</strong><span>{days.begun ? 'Starts tomorrow.' : `Expected ${longDay(days.starts)}.`} A few small actions for each day.</span></span><ChevronIcon size={18} />
  </Link>
);

export const StartRamadan = ({ days }: { days: RamadanDays }) => (
  <div className={s.stack}>
    <Crescent title="Plan for Ramadan">{days.begun ? 'Your plan starts tomorrow and ends with Ramadan' : `Expected ${longDay(days.starts)}, if the moon is seen`}</Crescent>
    <p className={s.text}>Your days will be different. Tell the coach about suhoor, work and your evenings, and it’ll suggest actions that fit.</p>
    <p className={s.note}>The coach can’t tell you who should fast or how. If you’re ill, ask your doctor and someone of knowledge.</p>
  </div>
);

/** Under the plan's actions: its first and last day, which only the moon decides. */
export function RamadanDates({ days }: { days: RamadanDays }) {
  const month = ramadanMonth(days);
  return (
    <>
      <p className={s.note}>Taraweeh shows on Today each night of Ramadan, as a bonus.</p>
      <div className={s.two}>
        <div className={s.cell}><strong>{cellDay(days.starts)}</strong><span>{days.begun ? 'the day it starts' : 'expected first day'}</span></div>
        <div className={s.cell}><strong>{cellDay(days.ends)}</strong><span>expected last day</span></div>
      </div>
      <p className={s.note}>If the moon changes the dates, your plan moves with them. It ends with Ramadan{monthEnd(month) < days.ends ? `, so there’s nothing to do at the end of ${monthName(month)}` : ''}.</p>
    </>
  );
}

export function SavedRamadan({ days, again, onAgain }: { days: RamadanDays; again: boolean; onAgain: () => void }) {
  return (
    <div className={`${g.body} ${s.stack}`} role="status">
      <Crescent title="Saved, in shaa Allaah">Your Ramadan plan starts {days.begun ? 'tomorrow' : `on ${longDay(days.starts)}, if the moon is seen`}.</Crescent>
      <p className={s.text}>{days.begun ? 'You’ll see its actions on Today from tomorrow.' : 'You’ll see its actions on Today from the first day. Until then, nothing changes, and nothing counts.'}</p>
      <ButtonLink to="/goals" block>See my goals</ButtonLink>
      {again && <p className={s.under}><TextButton onClick={onAgain}>Plan another goal</TextButton></p>}
    </div>
  );
}

/** The chat was for a Ramadan that has ended, or this has been switched off. */
export function RamadanOver({ sessionId, onEnded }: { sessionId: string; onEnded: () => void }) {
  const api = useContext(CoachApiContext);
  return (
    <div className={`${g.body} ${s.stack}`}>
      <Crescent title="This plan has closed">It was for Ramadan. Goals you saved haven’t changed.</Crescent>
      <Button block onClick={() => { void api.finish(sessionId, false).catch(() => undefined); onEnded(); }}>Plan another goal</Button>
      <p className={s.under}><Link to="/goals" className={g.textLink}>Back to Goals</Link></p>
    </div>
  );
}
