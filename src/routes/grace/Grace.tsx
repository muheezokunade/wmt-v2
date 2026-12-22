import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, Sheet, SubHeader, LoadError, skyEnd } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { bookLeave, cancelLeave, graceKey, graceMessage, requestPardon, useGrace, votePardon } from '../../lib/grace';
import { useMyMissItems } from '../../lib/missed';
import { canSleptOff, useSleptOff } from '../../lib/sleptOff';
import { SleptOffButton } from './SleptOffButton';
import s from './Grace.module.css';

const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const STATUS: Record<string, { word: string; tone: 'ok' | 'bad' | '' }> = {
  missed: { word: 'MISSED', tone: 'bad' },
  pardoned: { word: 'PARDONED', tone: 'ok' },
  leave: { word: 'LEAVE', tone: '' },
  paused: { word: 'PAUSED', tone: '' },
};

/**
 * Leave and grace (D-06; 07 C6; canvas "You › Leave and grace"): leave days left with "Take a
 * leave day" and "Use coins instead"; how grace works; standing in for your buddy (a pardon);
 * pardons to review if you're on the panel; comeback mode, pause and support plan; recent days.
 */
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const grace = useGrace(space.id, userId);
  const items = useMyMissItems(space.id, userId);
  const sleptOff = useSleptOff(space.id, userId);
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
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
  const month = new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(new Date()).toUpperCase();
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const lastOfNext = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 2, 0)).toISOString().slice(0, 10);
  const bailable = (items.data ?? []).find((i) => i.status === 'open' && i.kind !== 'buddy_note');
  const left = g?.leave.this_month ?? 0;

  return (
    <>
      <SubHeader title="Leave and grace" subline="For the days that go wrong" backTo="/you" />
      <div className={s.body}>
        {notLoaded(grace) ? <LoadError what="your leave days" reads={[grace]} /> : (
        <section className={s.hero} aria-label="Leave days" data-sky-end="" ref={skyEnd}>
          <div className={s.heroLabel}>{month}</div>
          <div className={s.heroNum}>
            {g ? left : '…'}
            <span className={s.heroUnit}> leave day{left === 1 ? '' : 's'} left</span>
          </div>
          <div className={s.heroLine}>You get 1 leave day a month; an unused day carries over, up to 2.</div>
          <div className={s.pair}>
            <Button disabled={busy || !g} onClick={() => setPicking((p) => !p)}>
              Take a leave day
            </Button>
            {bailable ? (
              <ButtonLink variant="secondary" to={`/today/item/${bailable.id}`}>
                Use coins instead
              </ButtonLink>
            ) : (
              <Button variant="secondary" disabled>
                Use coins instead
              </Button>
            )}
          </div>
          {picking && (
            <div className={s.picker}>
              <input aria-label="Leave day" type="date" className={s.input} min={tomorrow} max={lastOfNext} value={day} onChange={(e) => setDay(e.target.value)} />
              <Button
                disabled={busy || !day}
                onClick={() => void run(() => bookLeave(space.id, day), `Leave booked for ${shortDay(day)}. Tasks pause that day and your streak is safe.`).then(() => setPicking(false))}
              >
                Book
              </Button>
            </div>
          )}
          {(g?.bookedLeave ?? []).map((l) => (
            <p key={l.day} className={s.notice}>
              Leave on {shortDay(l.day)}.{' '}
              <button type="button" className={s.link} disabled={busy} onClick={() => void run(() => cancelLeave(space.id, l.day), 'Leave cancelled.')}>
                Cancel
              </button>
            </p>
          ))}
        </section>
        )}

        {notice && (
          <p className={s.notice} role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}

        {(g?.pardonable ?? []).map((p) => (
          <div key={`${p.member_id}-${p.day}`} className={s.card}>
            <p className={s.cardText}>
              {p.first_name ?? 'Your buddy'} missed {shortDay(p.day)}. You can stand in and ask the panel for a pardon. It costs you 10 coins; if
              it&apos;s granted you get them back plus 5.
            </p>
            <Button disabled={busy} onClick={() => void run(() => requestPardon(space.id, p.member_id, p.day), 'Asked. The panel will vote.')}>
              Stand in for 10 coins
            </Button>
          </div>
        ))}

        {(g?.toReview ?? []).length > 0 && (
          <>
            <h2 className={s.h2}>Pardons to review</h2>
            {(g?.toReview ?? []).map((r) => (
              <div key={r.id} className={s.card}>
                <p className={s.cardText}>
                  {r.buddy_name ?? 'A buddy'} stood in for {r.member_name ?? 'a member'}&apos;s {shortDay(r.day)}.
                </p>
                <p className={s.votes}>
                  {r.yes} yes · {r.no} no · a majority of {r.panel} decides{r.my_vote === null ? '' : ` · you said ${r.my_vote ? 'yes' : 'no'}`}
                </p>
                <div className={s.pair}>
                  <Button disabled={busy} onClick={() => void run(() => votePardon(r.id, true), 'Vote counted.')}>
                    Grant
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => void run(() => votePardon(r.id, false), 'Vote counted.')}>
                    Don&apos;t grant
                  </Button>
                </div>
              </div>
            ))}
          </>
        )}

        <h2 className={s.h2}>How grace works</h2>
        {/* UI audit finding 33: each rule is a short row; the detail is one tap deeper. */}
        <div className={s.lookGroup}>
        <RuleRow title="Leave day" summary="Book it before the day. 1 a month.">
          Book a leave day before the day. Your tasks pause and your streak is protected. You get 1 a month, and an unused day
          carries over, up to 2.
        </RuleRow>
        <RuleRow title="Pardon" summary="For a day already missed.">
          Your buddy stands in for you for 10 coins. The review panel votes, and a majority grants it.
        </RuleRow>
        <RuleRow title="After a miss" summary="Two voice notes by 9am, then a donation.">
          A 5-minute voice note from you by 9am, your buddy&apos;s 2-minute note by 9am, and proof of a ₦5,000 donation within 72
          hours. Anything overdue pauses ticking until it&apos;s cleared.
        </RuleRow>
        <RuleRow title="Use coins instead" summary="Clear your own voice note or a donation.">
          Your own voice note: 100 coins. A donation: 50 coins. Your buddy&apos;s note can&apos;t be cleared with coins.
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
            <span className={s.rowSub}>Had a hard run? Comeback mode gives you a 3-day plan with up to 3 focus tasks.</span>
          </span>
        </Link>
        <Link to="/you/grace/pause" className={s.row}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Request a pause</span>
            <span className={s.rowSub}>
              {g?.pause
                ? `Paused ${shortDay(g.pause.start_day)} to ${shortDay(g.pause.end_day)}.`
                : 'For a hard stretch: 1 to 30 days, all your actions or some. An admin approves it.'}
            </span>
          </span>
        </Link>
        <div className={s.row}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Support plan</span>
            <span className={s.rowSub}>{g?.support ? `Active${g.support.mentor ? ` with ${g.support.mentor}` : ''}` : g ? 'None needed right now' : '…'}</span>
          </span>
        </div>
        </div>

        <h2 className={s.h2}>Recent</h2>
        {(g?.recent ?? []).length === 0 && <p className={s.help}>Nothing in the last 30 days.</p>}
        {(g?.recent ?? []).length > 0 && <div className={s.lookGroup}>{(g?.recent ?? []).map((r) => {
          const note = (g?.buddyNotes ?? []).find((n) => n.day === r.day);
          const used = sleptOff.data?.used?.day === r.day ? sleptOff.data.used : null;
          const st = used && r.status === 'missed' ? { word: 'I SLEPT OFF', tone: '' as const } : (STATUS[r.status] ?? { word: r.status.toUpperCase(), tone: '' });
          return (
            <div key={r.day} className={s.row}>
              <span className={s.rowText}>
                <span className={s.rowTitle}>
                  {shortDay(r.day)} · {r.status}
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
        <div style={{ marginTop: 18 }}>
          <Link to="/terms" className={s.link}>
            Read the covenant: the rules for a bad day
          </Link>
        </div>
      </div>
    </>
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
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </button>
      {open && <Sheet title={title} onClose={() => setOpen(false)}>{children}</Sheet>}
    </>
  );
}
