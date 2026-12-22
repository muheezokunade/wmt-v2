import { Link, useNavigate } from 'react-router-dom';
import { signOut } from '../../lib/auth';
import { useWhyPaused } from '../../lib/platform';
import { otherSpaceUrl, rememberSpace, useWhoRuns, type MySpace } from '../../lib/spaces';
import { AuthScreen } from '../auth/AuthScreen';
import s from '../auth/AuthScreen.module.css';

/**
 * MT-05: what everyone in a paused (or closed) Space sees instead of the app. Their other Spaces stay a tap away: on a Space's
 * own address (MT-08) at that Space's address, since this one would only open the paused Space again.
 */
export function PausedSpace({ space, others, onRefresh }: { space: MySpace; others: MySpace[]; onRefresh: () => void }) {
  const navigate = useNavigate();
  const closed = space.status === 'archived';
  const why = useWhyPaused(space.id, space.role === 'owner' && !closed).data;
  const runs = useWhoRuns(space.id, space.role !== 'owner' && !closed).data;
  const open = others.filter((x) => !x.status || x.status === 'active');
  return (
    <AuthScreen
      documentTitle={closed ? 'Group closed' : 'Group paused'}
      title={closed ? `${space.name} has closed` : `${space.name} is paused`}
      compactTitle
      lead={closed ? 'Your record is kept. If you have a question about a payment or anything else, message WMT.' : 'Days don’t count while it’s paused: nothing is missed, nothing new is owed and nobody is charged. You’ll carry on where you left off when it opens again.'}
      footer={<Link className={s.quiet} to="/you/delete">Delete my account</Link>}
    >
      {!closed && <p className={s.lead}>{space.role === 'owner' ? `WMT paused it${why ? `: ${why}` : ''}. Only WMT can open it again.` : runs ? `For the reason, ask ${runs}, who runs it.` : 'For the reason, ask the person who runs it.'}</p>}
      <div className={s.actions}>
        {open.map((x) => (
          <button key={x.id} type="button" className={s.button} onClick={() => { rememberSpace(x.id); window.location.assign(otherSpaceUrl(x)); }}>Open {x.name}</button>
        ))}
        {closed && !open.some((x) => x.slug === 'wmt') && <Link className={`${s.button} ${open.length ? s.glassButton : ''}`} to="/join/2027">Join WMT 2027</Link>}
        {closed && <Link className={`${s.button} ${s.glassButton}`} to="/contact">Contact WMT</Link>}
        {!closed && <button type="button" className={`${s.button} ${open.length ? s.glassButton : ''}`} onClick={onRefresh}>See if it’s open</button>}
        <button type="button" className={`${s.button} ${s.glassButton}`} onClick={async () => { await signOut(); navigate('/signin', { replace: true }); }}>Sign out</button>
      </div>
    </AuthScreen>
  );
}
