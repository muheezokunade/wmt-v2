import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LeftNote } from '../../app/LeftNote';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, HoldButton, Sheet, TextButton } from '../../components/ui';
import { lastPaidAt, longDate } from '../../lib/membershipWords';
import { useSpaceRules } from '../../lib/onboarding';
import { leaveMessage, leaveSpace, leavingKey, useLeaving } from '../../lib/leaveSpace';
import { openGroup } from '../../lib/openGroup';
import { mySpacesKey, type MySpace } from '../../lib/spaces';
import s from './You.module.css';

/** As Membership says it: a paid month shows its last paid day, a free trial the day it ends, and never a day that has passed. */
const day = (iso: string, trial = false, lock?: string) => (trial ? longDate(iso) : longDate(Math.max(lastPaidAt(iso, lock), Date.now())));

/** Settings › Your groups, for someone in more than one: open another, or leave one (SPACES-EXIT). */
export function YourGroups({ userId, groups }: { userId: string; groups: MySpace[] }) {
  const space = useSpace();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<MySpace | null>(null);
  const [left, setLeft] = useState<string | null>(null);

  async function done(group: MySpace, until: string | null, lock?: string) {
    setAsking(null);
    if (until) { setLeft(`You’ll stay in ${group.name} until ${day(until, false, lock)}, and then you’re out.`); return; }
    const next = groups.filter((g) => g.id !== group.id && (!g.status || g.status === 'active'));
    if (group.id === space.id) { openGroup(next.find((g) => g.slug === 'wmt') ?? next[0]!, group.name); return; }
    setLeft(`You’ve left ${group.name}.`);
    await queryClient.invalidateQueries({ queryKey: mySpacesKey(userId) });
  }

  // Leaving one of two leaves one: the list goes, but what just happened still shows.
  if (groups.length < 2) return left ? <LeftNote>{left}</LeftNote> : null;
  return (
    <section className={s.section} aria-labelledby="spaces-h">
      <h3 id="spaces-h">Your groups</h3>
      {groups.map((g) => (
        <div key={g.id} className={s.spaceRow} data-runs={g.role === 'owner' || undefined}>
          <span>{g.name}{g.role === 'owner' && <span className={s.help} style={{ display: 'block', fontWeight: 400 }}>You run this group</span>}</span>
          {g.role !== 'owner' && (!g.status || g.status === 'active') && <TextButton aria-label={`Leave ${g.name}`} onClick={() => { setLeft(null); setAsking(g); }}>Leave</TextButton>}
          {g.id === space.id ? <span className={s.help}>Open now</span> : <Button variant="secondary" aria-label={`Switch to ${g.name}`} onClick={() => openGroup(g)}>Switch</Button>}
        </div>
      ))}
      {left && <LeftNote>{left}</LeftNote>}
      {asking && <Leave group={asking} here={asking.id === space.id} onClose={() => setAsking(null)} onLeft={(until, lock) => void done(asking, until, lock)} />}
    </section>
  );
}

function Leave({ group, here, onClose, onLeft }: { group: MySpace; here: boolean; onClose: () => void; onLeft: (until: string | null, lock?: string) => void }) {
  const queryClient = useQueryClient();
  // PAID-UP-TO: the day they stay in until goes by this group's own lock (each group has its own).
  const lock = useSpaceRules(group.id).data?.lockTime;
  const leaving = useLeaving(group.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Never answer from a date kept from before: wait for this opening's own answer.
  const l = leaving.isFetching ? undefined : leaving.data;

  async function go(until: string | null) {
    setBusy(true); setError(null);
    try {
      await leaveSpace(group.id, until);
      onLeft(until, lock);
    } catch (err) {
      setError(leaveMessage(err));
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: leavingKey(group.id) });
    }
  }
  const cant = l?.why === 'owner' ? 'You run this group, so you can’t leave it.'
    : l?.why === 'only_group' ? 'This is your only open group, so you can’t leave it.'
    : l?.why === 'leaving_other' ? 'You’re already leaving your other group, so you can’t leave this one too.'
    : l?.why === 'payment_in_progress' ? 'A payment for this group is still going through. Wait for it to finish, then leave.'
    : l?.why === 'already' ? `You’re already leaving${l.until ? `. You’re in until ${day(l.until, l.trial, lock)}` : ''}. Nothing more is charged.`
    : l?.why === 'cancel_first' ? `To leave ${group.name}, cancel your membership. ${here ? '' : `Open ${group.name} first, then go to You › Membership. `}It’s free, and you stay in until the end of what you’ve paid for.` : null;
  return (
    <Sheet title={l?.why === 'already' ? `Leaving ${group.name}` : `Leave ${group.name}?`} closeLabel={cant ? 'Close' : 'Stay'} onClose={() => { if (!busy) onClose(); }}
      instead={l && !cant && !leaving.isError && <HoldButton block variant="secondary" className={s.leaveNow} disabled={busy} onConfirm={() => void go(l.until)}>{busy ? 'Leaving…' : `Leave ${group.name}`}</HoldButton>}>
      {error && <p className={s.error} role="alert">{error}</p>}
      {leaving.isError && !leaving.isFetching ? (
        <>
          <p className={s.error} role="alert">We couldn’t check your membership there. Check your connection.</p>
          <div className={s.actions}><Button block onClick={() => void leaving.refetch()}>Try again</Button></div>
        </>
      ) : !l ? <p className={s.readOnly} role="status">Checking your membership there…</p> : cant ? (
        <>
          <p className={s.readOnly}>{cant}</p>
          {l.why === 'cancel_first' && here && <div className={s.actions}><ButtonLink to="/you/membership" block>Go to Membership</ButtonLink></div>}
          {l.why === 'cancel_first' && !here && <div className={s.actions}><Button block onClick={() => openGroup(group)}>Open {group.name}</Button></div>}
        </>
      ) : (
        <>
          <p className={s.readOnly}>
            {l.until ? `You’ve paid up to ${day(l.until, false, lock)}, so you’ll stay in until then. Nothing more is charged, and nothing is refunded.` : 'You’ll be out straight away.'}
          </p>
          <p className={s.readOnly}>What you did there is kept, so it’s here if you come back. If you have a family there, they’ll be told you’ve left.</p>
        </>
      )}
    </Sheet>
  );
}
