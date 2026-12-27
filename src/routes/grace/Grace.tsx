import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, LoadError, Sheet, SubHeader, skyEnd } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { bookLeave, cancelLeave, graceKey, graceMessage, requestPardon, useGrace, votePardon } from '../../lib/grace';
import { isoDate } from '../../lib/goals';
import { BAIL_COST, naira, useMyMissItems } from '../../lib/missed';
import { clockLabel, useSpaceRules, type SpaceRules } from '../../lib/onboarding';
import { addDays, dayOptions, pauseDates } from '../../lib/pauseRequests';
import { canSleptOff, useSleptOff } from '../../lib/sleptOff';
import { SleptOffButton } from './SleptOffButton';
import s from './Grace.module.css';

const shortDay = (day: string) => pauseDates(day, day);
const monthName = (day: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const STATUS: Record<string, { word: string; tone: 'ok' | 'bad' | '' }> = {
  missed: { word: 'MISSED', tone: 'bad' },
  pardoned: { word: 'PARDONED', tone: 'ok' },
  leave: { word: 'LEAVE', tone: '' },
  paused: { word: 'PAUSED', tone: '' },
};

/**
 * Leave and grace (D-06; 07 C6; canvas "You › Leave and grace"): leave days left with "Take a
 * leave day", or the pause that's booked or running; "Pay with coins" while something is owed;
 * standing in for your buddy (a pardon); pardons to review if you're on the panel; what you can do;
 * recent days. The words are the UX audit's (22 Dec, M-50 to M-57), true to what the database does.
 */
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const grace = useGrace(space.id, userId);
  const items = useMyMissItems(space.id, userId);
  const sleptOff = useSleptOff(space.id, userId);
  const rules = useSpaceRules(space.id);
  const [changing, setChanging] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // PARDON-NO-PANEL: an error shows beside the button that caused it (its place's key), not at the top of the page.
  const [errorAt, setErrorAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, done?: string, at: string | null = null) {
    setBusy(true);
    setError(null);
    setErrorAt(at);
    setNotice(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: graceKey(space.id) });
      await queryClient.invalidateQueries({ queryKey: ['my-day'] });
      if (done) setNotice(done);
    } catch (err) {
      setError(graceMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const g = grace.data;
  const today = isoDate(new Date());
  const month = monthName(today);
  const lastOfNext = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) + 1, 0)).toISOString().slice(0, 10);
  const pause = g?.pause ?? null;
  const paused = pause !== null && pause.start_day <= today;
  // Leave is for this month or next, not a day already booked, and not one inside a pause (it already counts for nothing).
  const leaveDays = dayOptions(addDays(today, 1), lastOfNext, (d) =>
    (pause !== null && d >= pause.start_day && d <= pause.end_day)
    || (g?.bookedLeave ?? []).some((l) => l.day === d)
    || (d.slice(0, 7) === today.slice(0, 7) ? g?.leave.this_month : g?.leave.next_month) === 0);
  const bailable = (items.data ?? []).find((i) => i.status === 'open' && i.kind !== 'buddy_note');
  const left = g?.leave.this_month ?? 0;

  return (
    <>
      <SubHeader title="Leave and grace" subline="For the days that go wrong" backTo="/you" />
      <div className={s.body}>
        {notLoaded(grace) ? <LoadError what="your leave days" reads={[grace]} /> : (
        <section className={s.hero} aria-label="Leave days" data-sky-end="" ref={skyEnd}>
          {pause ? (
            <>
              <div className={s.heroLabel}>{paused ? 'PAUSED NOW' : 'PAUSE BOOKED'}</div>
              <div className={s.heroDates}>{pauseDates(pause.start_day, pause.end_day)}</div>
              <div className={s.heroLine}>
                {paused ? 'Nothing counts' : 'Nothing will count'} on these days and your streak is safe. You&apos;re back on {shortDay(addDays(pause.end_day, 1))}.
              </div>
            </>
          ) : (
            <>
              <div className={s.heroLabel}>{month.toUpperCase()}</div>
              <div className={s.heroNum}>
                {g ? left : '…'}
                <span className={s.heroUnit}> leave day{left === 1 ? '' : 's'} left</span>
              </div>
              <div className={s.heroLine}>You get 1 leave day a month. An unused day carries over, up to 2.</div>
            </>
          )}
          <div className={pause || bailable ? s.pair : s.single}>
            {pause && <ButtonLink to="/you/grace/pause">{paused ? 'See your pause' : 'See or cancel it'}</ButtonLink>}
            <Button variant={pause ? 'secondary' : 'primary'} disabled={busy || !g || leaveDays.length === 0} aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
              Take a leave day
            </Button>
            {bailable && !pause && (
              <ButtonLink variant="secondary" to={`/today/item/${bailable.id}`}>
                Pay with coins
              </ButtonLink>
            )}
          </div>
          {g && leaveDays.length === 0 && <div className={s.heroLine}>You have no leave days left to book for this month or next.</div>}
          {picking && (
            <div className={s.picker}>
              <select aria-label="Leave day" className={s.input} value={day} onChange={(e) => setDay(e.target.value)}>
                <option value="">Choose a day</option>
                {leaveDays.map((d) => <option key={d} value={d}>{shortDay(d)}</option>)}
              </select>
              <Button
                disabled={busy || !day}
                onClick={() => void run(() => bookLeave(space.id, day), `Leave booked for ${shortDay(day)}. Nothing counts that day and your streak is safe.`, 'leave').then(() => { setPicking(false); setDay(''); })}
              >
                Book
              </Button>
            </div>
          )}
          {error && errorAt === 'leave' && <p className={s.error} role="alert">{error}</p>}
        </section>
        )}

        {(g?.bookedLeave ?? []).length > 0 && (
          <div className={`${s.lookGroup} ${s.booked}`}>
            {(g?.bookedLeave ?? []).map((l) => (
              <div key={l.day} className={s.row}>
                <span className={s.rowText}>
                  <span className={s.rowTitle}>{shortDay(l.day)}</span>
                  <span className={s.rowSub}>{l.day > today ? `Leave booked. Already taken off ${monthName(l.day)}'s days.` : 'A leave day. Nothing counts today; your streak is safe.'}</span>
                </span>
                {l.day > today && <Button variant="secondary" disabled={busy} aria-label={`Cancel leave on ${shortDay(l.day)}`}
                  onClick={() => void run(() => cancelLeave(space.id, l.day), 'Leave cancelled.', `cancel-${l.day}`)}>
                  Cancel leave
                </Button>}
                {error && errorAt === `cancel-${l.day}` && <p className={s.error} role="alert">{error}</p>}
              </div>
            ))}
          </div>
        )}

        {notice && (
          <p className={s.notice} role="status">
            {notice}
          </p>
        )}
        {error && errorAt === null && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}

        {(g?.pardonable ?? []).map((p) => (
          <div key={`${p.member_id}-${p.day}`} className={s.card}>
            {g?.panelReady === false ? (
              // PARDON-NO-PANEL (Reviewer 19:08): the whole card says it plainly.
              <p className={s.cardText}>
                {p.first_name ? `Your buddy ${p.first_name}` : 'Your buddy'} missed {shortDay(p.day)}. There’s no pardon panel yet, so you can’t stand in for them.
                An admin can undo a missed day: ask one of them.
              </p>
            ) : (
              <>
                <p className={s.cardText}>
                  {p.first_name ? `Your buddy ${p.first_name}` : 'Your buddy'} missed {shortDay(p.day)}. You can stand in for them and ask for a pardon.
                  Members chosen by your admins vote on it: the pardon panel.
                </p>
                <p className={s.cardText}>
                  It costs 10 coins. If the panel says yes, you get 15 back. If it says no, you don&apos;t get the 10 back. If it doesn&apos;t decide within 7 days, you do.
                </p>
                <Button disabled={busy} onClick={() => void run(() => requestPardon(space.id, p.member_id, p.day), 'Asked. The panel will vote.', `pardon-${p.member_id}-${p.day}`)}>
                  Stand in for 10 coins
                </Button>
              </>
            )}
            {error && errorAt === `pardon-${p.member_id}-${p.day}` && <p className={s.error} role="alert">{error}</p>}
          </div>
        ))}

        {(g?.toReview ?? []).length > 0 && (
          <>
            <h2 className={s.h2}>Pardons to review</h2>
            {(g?.toReview ?? []).map((r) => (
              <div key={r.id} className={s.card}>
                <p className={s.cardText}>
                  {r.member_name ?? 'A member'} missed {shortDay(r.day)}. {r.buddy_name ?? 'Their buddy'} is standing in for them. Should the miss be pardoned?
                </p>
                {r.my_vote !== null && changing !== r.id ? (
                  <>
                    <p className={s.voted}>You said {r.my_vote ? 'yes' : 'no'}.</p>
                    <p className={s.votes}>{r.yes} yes and {r.no} no so far. It&apos;s decided when more than half of the panel agrees.</p>
                    <button type="button" className={s.link} disabled={busy} onClick={() => setChanging(r.id)}>Change my answer</button>
                  </>
                ) : (
                  <>
                    <p className={s.votes}>{r.yes} yes and {r.no} no so far. It&apos;s decided when more than half of the panel agrees.</p>
                    <div className={s.pair}>
                      {[true, false].map((yes) => (
                        <Button key={String(yes)} variant={yes ? 'primary' : 'secondary'} disabled={busy}
                          onClick={() => void run(() => votePardon(r.id, yes), 'Your answer is counted.', `vote-${r.id}`).then(() => setChanging(null))}>
                          {yes ? 'Yes, pardon it' : 'No'}
                        </Button>
                      ))}
                    </div>
                    {error && errorAt === `vote-${r.id}` && <p className={s.error} role="alert">{error}</p>}
                  </>
                )}
              </div>
            ))}
          </>
        )}

        <h2 className={s.h2}>What you can do</h2>
        {/* UI audit finding 33: each rule is a short row; the detail is one tap deeper. */}
        <div className={s.lookGroup}>
        <RuleRow title="Leave day" summary="Book it before the day. 1 a month.">
          Book a leave day before the day. Nothing counts that day and your streak is safe. You get 1 a month, and an unused day
          carries over, up to 2.
        </RuleRow>
        <RuleRow title="Pardon" summary="For a day already missed.">
          Your buddy can stand in for you, within 7 days, for 10 of their coins. The pardon panel, members chosen by your admins, votes. If more
          than half say yes, the day is pardoned and you owe nothing for it.
        </RuleRow>
        <RuleRow title="After a missed day" summary={rules.data ? missSummary(rules.data) : 'What you owe, and by when.'}>
          {rules.data ? <MissRules r={rules.data} /> : <LoadError what="the rules" reads={[rules]} />}
        </RuleRow>
        <RuleRow title="Pay with coins" summary="Use coins to cover a voice note or a donation you owe.">
          Your own voice note costs {BAIL_COST.reflection_note} coins. A donation costs {BAIL_COST.donation}. You can&apos;t use coins for a voice note you owe your buddy.
          Open what you owe on Today to pay.
        </RuleRow>
        {sleptOff.data?.enabled && (
          <RuleRow title="I slept off" summary="Once a month, reopen a missed day.">
            Slept through and missed a day? Once a calendar month you can reopen one missed day and tick it as if it were before 11pm.
            If you get the day above 80%, anything still owed for it (voice notes, a donation) is cleared and any coins you paid to
            clear it come back. If not, it&apos;s still owed, but it doesn&apos;t count against the day you use this on. Your
            buddy is told. It doesn&apos;t carry over to the next month.
          </RuleRow>
        )}
        <Link to="/you/grace/comeback" className={s.row}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Comeback mode</span>
            <span className={s.rowSub}>After a hard run: put up to 3 things first for 3 days.</span>
          </span>
          <ChevronIcon />
        </Link>
        <Link to="/you/grace/pause" className={s.row}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Pause</span>
            <span className={s.rowSub}>
              {pause
                ? `${paused ? 'On now' : 'Booked'}: ${pauseDates(pause.start_day, pause.end_day)}.`
                : 'For a hard stretch: 1 to 30 days, all your actions or some. An admin approves it.'}
            </span>
          </span>
          <ChevronIcon />
        </Link>
        <div className={s.row}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Support plan</span>
            <span className={s.rowSub}>{g?.support ? `Active${g.support.mentor ? ` with ${g.support.mentor}` : ''}` : g ? 'If you need more help, an admin can set one up with you.' : '…'}</span>
          </span>
        </div>
        </div>

        {/* B-01: nothing about the days until we know them; the error above says what didn't load. */}
        {g && <h2 className={s.h2}>Your recent days</h2>}
        {g && g.recent.length === 0 && <p className={s.help}>Nothing in the last 30 days.</p>}
        {(g?.recent ?? []).length > 0 && <div className={s.lookGroup}>{(g?.recent ?? []).map((r) => {
          const note = (g?.buddyNotes ?? []).find((n) => n.day === r.day);
          const used = sleptOff.data?.used?.day === r.day ? sleptOff.data.used : null;
          const st = used && r.status === 'missed' ? { word: 'I SLEPT OFF', tone: '' as const } : (STATUS[r.status] ?? { word: r.status.toUpperCase(), tone: '' });
          return (
            <div key={r.day} className={s.row}>
              <span className={s.rowText}>
                <span className={s.rowTitle}>
                  {shortDay(r.day)}
                </span>
                {note && <Link to={`/today/item/${note.id}?from=grace`} className={s.link}>Hear your buddy&apos;s note</Link>}
                {used?.open && <Link to={`/today/slept-off/${r.day}`} className={s.link}>Tick this day</Link>}
                {!used && userId && canSleptOff(sleptOff.data, r.status) && (
                  <SleptOffButton spaceId={space.id} userId={userId} day={r.day} to={`/today/slept-off/${r.day}`} variant="secondary" />
                )}
              </span>
              <span className={`${s.tag} ${st.tone === 'ok' ? s.tagOk : st.tone === 'bad' ? s.tagBad : ''}`}>{st.word}</span>
            </div>
          );
        })}</div>}
        <div className={`${s.lookGroup} ${s.booked}`}>
          <Link to="/terms" className={s.row}>
            <span className={s.rowText}><span className={s.rowTitle}>The covenant: rules for a missed day</span></span>
            <ChevronIcon />
          </Link>
        </div>
      </div>
    </>
  );
}

/** What a missed day asks for, as this group has it set (private.sync_miss_items). */
function missSummary(r: SpaceRules): string {
  const parts = [
    r.reflectionMinutes > 0 && `send a voice note by ${clockLabel(r.notesDue)} the next morning`,
    r.pledgeKobo > 0 && `give ${naira(r.pledgeKobo)} to charity within ${r.pledgeHours} hours`,
  ].filter(Boolean).join(', and ');
  return parts ? `${parts.charAt(0).toUpperCase()}${parts.slice(1)}.` : 'Nothing is owed.';
}

function MissRules({ r }: { r: SpaceRules }) {
  const by = `by ${clockLabel(r.notesDue)} the next morning`;
  return (
    <ul className={s.owed}>
      {r.reflectionMinutes > 0 && <li>Your own voice note, at least {r.reflectionMinutes} minutes, {by}.</li>}
      {r.buddyMinutes > 0 && <li>Your buddy sends you one too, at least {r.buddyMinutes} minutes, {by}.</li>}
      {r.pledgeKobo > 0 && <li>A {naira(r.pledgeKobo)} donation to a charity you choose, with proof, within {r.pledgeHours} hours of the day closing.</li>}
      <li>Whoever is late can&apos;t tick until it&apos;s done.</li>
    </ul>
  );
}

function RuleRow({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${s.row} ${s.ruleRow}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className={s.rowText}>
          <span className={s.rowTitle}>{title}</span>
          <span className={s.rowSub}>{summary}</span>
        </span>
        <ChevronIcon />
      </button>
      {open && <Sheet title={title} onClose={() => setOpen(false)}>{children}</Sheet>}
    </>
  );
}
