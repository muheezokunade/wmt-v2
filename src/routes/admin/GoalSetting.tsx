import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { Button, LoadError, SegmentedControl, Sheet, SubHeader } from '../../components/ui';
import { useAdminMembers } from '../../lib/adminMembers';
import { toFind } from '../../lib/findMembers';
import { BAD_UNTIL, OPEN_DAYS, closeGoalSetting, openGoalSetting, openingMessage, openingsKey, untilOk, untilWords, useGoalOpenings, type OwnerOpening } from '../../lib/goalOpening';
import { daysLeftInMonth, isoDate, monthName, nextMonthStart, tomorrowOf } from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import { MemberFinder } from './MemberFinder';
import s from './Admin.module.css';
import g from './GoalSetting.module.css';

/** What an address that isn't there answers with (RouteError). */
const notFound = () => Object.assign(new Error('Not found'), { status: 404, statusText: 'Not Found', internal: false, data: null });

/**
 * /admin/goal-setting (GOAL-WINDOW-OWNER): the owner opens goal setting in the middle of a month, for everyone or one member,
 * until a day and time, and can close it. It's the owner's alone: for anyone else, admins too, the page isn't there.
 */
export function Component() {
  const space = useSpace();
  if (space.role !== 'owner') throw notFound();
  return <GoalSetting spaceId={space.id} />;
}

const dayAt = (now: Date, days: number) => isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
const two = (n: number) => String(n).padStart(2, '0');

function GoalSetting({ spaceId }: { spaceId: string }) {
  const queryClient = useQueryClient();
  const openings = useGoalOpenings(spaceId, true);
  const members = useAdminMembers(spaceId);
  const now = new Date();
  const [who, setWho] = useState<'everyone' | 'one'>('everyone');
  const [member, setMember] = useState('');
  const [day, setDay] = useState(() => isoDate(tomorrowOf(now)));
  const [time, setTime] = useState('21:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  // It reaches every member, so for everyone one tap isn't enough.
  const [asking, setAsking] = useState<Date | null>(null);
  const date = useRef<HTMLInputElement>(null);

  const people = (members.data ?? []).filter((m) => m.membership_status === 'active').map((m) => toFind(m, members.data ?? []));
  const target = who === 'everyone' ? null : member;
  const open = (openings.data ?? []).filter((o) => Date.parse(o.until) > now.getTime());
  const already = open.find((o) => o.user_id === target);
  const nameOf = (id: string | null, first?: string | null) => (id === null ? 'Everyone' : people.find((p) => p.id === id)?.label() ?? first ?? 'A member');

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError('');
    setSaid('');
    try {
      await action();
      await Promise.all([openingsKey(spaceId), ['goal-opening']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      setSaid(done);
    } catch (err) {
      setError(openingMessage(err));
    } finally {
      setBusy(false);
    }
  }
  function send() {
    setSaid('');
    if (who === 'one' && !member) return setError('Choose a member first.');
    const until = new Date(`${day}T${time}`);
    if (!untilOk(until, new Date())) return setError(BAD_UNTIL);
    setError('');
    if (target === null && !already) return setAsking(until);
    openFor(until);
  }
  function openFor(until: Date) {
    void run(() => openGoalSetting(spaceId, until, target), `Open for ${target === null ? 'everyone' : nameOf(target)} until ${untilWords(until)}.`);
  }
  /** The same one again, with its time in the form, to move its end. */
  function change(o: OwnerOpening) {
    const until = new Date(o.until);
    setError('');
    setSaid('');
    setWho(o.user_id === null ? 'everyone' : 'one');
    setMember(o.user_id ?? '');
    setDay(isoDate(until));
    setTime(`${two(until.getHours())}:${two(until.getMinutes())}`);
    date.current?.focus();
  }

  return (
    <>
      <SubHeader title="Open goal setting" subline="Let members change this month’s goals" backTo="/admin" />
      <div className={s.body}>
        <p className={g.note}>Changes start the next day. Days already closed stay as they are.</p>
        {daysLeftInMonth(now) === 0 && <p className={g.note}>Today is {monthName(isoDate(now))}’s last day, so members change their goals for {monthName(nextMonthStart(now))} from noon, as usual.</p>}
        {notLoaded(openings) && <LoadError what="what’s open now" reads={[openings]} />}
        {open.length > 0 && (
          <section aria-labelledby="open-now">
            <div className={s.sectionHead}><h2 id="open-now">Open now</h2></div>
            {open.map((o) => (
              <div key={o.id} className={g.open} role="group" aria-label={nameOf(o.user_id, o.first_name)}>
                <div><h3>{nameOf(o.user_id, o.first_name)}</h3><p>Until {untilWords(o.until)}</p></div>
                <div className={g.does}>
                  <Button variant="secondary" disabled={busy} onClick={() => change(o)}>Change the time</Button>
                  <Button variant="secondary" disabled={busy} onClick={() => void run(() => closeGoalSetting(spaceId, o.user_id), `Closed for ${o.user_id === null ? 'everyone' : nameOf(o.user_id, o.first_name)}.`)}>Close now</Button>
                </div>
              </div>
            ))}
          </section>
        )}

        <div className={s.sectionHead}><h2>{already ? 'Change the time' : 'Open it'}</h2></div>
        <SegmentedControl label="Who is it for?" value={who} onChange={(id) => { setWho(id); setError(''); }}
          options={[{ id: 'everyone', name: 'Everyone' }, { id: 'one', name: 'One member' }]} />
        {who === 'one' && (
          <div className={g.who}>
            <MemberFinder id="goal-member" people={people} read={members} chosen={people.find((p) => p.id === member)} onChoose={(id) => { setMember(id); setError(''); }} />
          </div>
        )}
        <fieldset className={g.when}>
          <legend className={s.label}>Until when? <span className={s.muted}>(up to {OPEN_DAYS} days)</span></legend>
          <input ref={date} type="date" aria-label="Day" className={s.input} min={isoDate(now)} max={dayAt(now, OPEN_DAYS)} value={day} onChange={(e) => { setDay(e.target.value); setError(''); }} />
          <input type="time" aria-label="Time" className={s.input} value={time} onChange={(e) => { setTime(e.target.value); setError(''); }} />
        </fieldset>
        {error && <p className={s.errors} role="alert">{error}</p>}
        <div style={{ marginTop: 20 }}>
          <Button block disabled={busy} onClick={send}>{busy ? 'Saving…' : already ? 'Save the new time' : 'Open'}</Button>
        </div>
        {asking && (
          <Sheet title={`Open goal setting for everyone until ${untilWords(asking)}?`} closeLabel="Not now" onClose={() => setAsking(null)}>
            <Button block onClick={() => { setAsking(null); openFor(asking); }}>Open</Button>
          </Sheet>
        )}
        <p role="status" className={said ? s.summary : undefined}>{said}</p>
      </div>
    </>
  );
}
