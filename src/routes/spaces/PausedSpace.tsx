import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { JoinLink } from '../website/JoinLink';
import { reopenGroup, reopenMessage, useClosedByOwner } from '../../lib/closeGroup';
import { useLeavePhone } from '../offline/useLeavePhone';
import { useWhyPaused } from '../../lib/platform';
import { otherSpaceUrl, rememberSpace, useWhoRuns, type MySpace } from '../../lib/spaces';
import { AuthScreen } from '../auth/AuthScreen';
import s from '../auth/AuthScreen.module.css';

/**
 * MT-05: what everyone in a paused (or closed) Space sees instead of the app. Their other Spaces stay a tap away: on a Space's
 * own address (MT-08) at that Space's address, since this one would only open the paused Space again.
 * One its owner closed (SPACES-EXIT) is theirs to open again, from here.
 */
export function PausedSpace({ space, others, onRefresh }: { space: MySpace; others: MySpace[]; onRefresh: () => void }) {
  const navigate = useNavigate();
  const { leave, sheet } = useLeavePhone();
  const closed = space.status === 'archived';
  const byOwner = useClosedByOwner(space.id, !closed);
  const owns = space.role === 'owner';
  const mine = byOwner.data === true && owns;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function reopen() {
    setBusy(true); setError(null);
    try { await reopenGroup(space.id); onRefresh(); } catch (err) { setError(reopenMessage(err)); setBusy(false); }
  }
  const why = useWhyPaused(space.id, owns && !closed && byOwner.data !== true).data;
  const runs = useWhoRuns(space.id, space.role !== 'owner' && !closed).data;
  const open = others.filter((x) => !x.status || x.status === 'active').sort((a, b) => Number(b.slug === 'wmt') - Number(a.slug === 'wmt'));
  // N-149: only WMT can open it again, so that's who its owner needs first.
  const asks = owns && !closed && !mine;
  const first = asks || mine;
  return (
    <AuthScreen
      documentTitle={closed || byOwner.data ? 'Group closed' : 'Group paused'}
      title={closed ? `${space.name} has closed` : byOwner.data ? `${space.name} is closed for now` : `${space.name} is paused`}
      compactTitle
      lead={closed ? 'Your record is kept, and you won’t be charged for it again. If you’d like to know why it closed, or have a question about a payment, message WMT.' : mine ? 'You closed your group. Nobody can use it, and nothing is missed or charged. Everything in it is kept.' : byOwner.data ? 'Your record is kept. Days don’t count while it’s closed: nothing is missed, nothing new is owed and nobody is charged. You’ll carry on where you left off when it opens again.' : 'Days don’t count while it’s paused: nothing is missed, nothing new is owed and nobody is charged. You’ll carry on where you left off when it opens again.'}
      footer={
        <>
          <button type="button" onClick={() => void leave(() => navigate('/signin', { replace: true }))}>Sign out</button>
          <br />
          <Link className={s.quiet} to="/you/delete">Delete my account</Link>
        </>
      }
    >
      {error && <p className={s.error} role="alert">{error}</p>}
      {!closed && !byOwner.isLoading && <p className={s.lead}>{mine ? 'When you open it again, everyone is told, and each payment date moves on by the time it was closed.' : byOwner.data ? `If you have a question, ask ${runs ? `${runs}, who runs it` : 'the person who runs it'}. If you can’t reach them, message WMT.` : owns ? `WMT paused your group${why ? `. The reason: ${why.replace(/[.\s]+$/, '')}` : ''}. If you have a question, or something to tell us, message us and we’ll reply.` : runs ? `For the reason, ask ${runs}, who runs it. If you can’t reach them, message WMT.` : 'For the reason, ask the person who runs it. If you can’t reach them, message WMT.'}</p>}
      <div className={s.actions}>
        {mine && <button type="button" className={s.button} disabled={busy} onClick={() => void reopen()}>{busy ? 'Opening…' : 'Open it again'}</button>}
        {asks && !byOwner.isLoading && <Link className={s.button} to="/contact">Contact WMT</Link>}
        {open.map((x, i) => (
          <button key={x.id} type="button" className={`${s.button} ${first || i > 0 ? s.glassButton : ''}`} onClick={() => { rememberSpace(x.id); window.location.assign(otherSpaceUrl(x)); }}>{x.slug === 'wmt' ? 'Go to the main WMT group' : `Open ${x.name}`}</button>
        ))}
        {closed && !open.some((x) => x.slug === 'wmt') && <JoinLink className={`${s.button} ${open.length ? s.glassButton : ''}`} />}
        {!closed && !mine && <button type="button" className={`${s.button} ${open.length || asks ? s.glassButton : ''}`} onClick={onRefresh}>See if it’s open</button>}
        {/* N-148: a way to reach someone. The person who runs it is only named: their number is theirs to give. */}
        {(closed || (!owns && !byOwner.isLoading)) && <Link className={`${s.button} ${s.glassButton}`} to="/contact">Contact WMT</Link>}
      </div>
      {sheet}
    </AuthScreen>
  );
}
