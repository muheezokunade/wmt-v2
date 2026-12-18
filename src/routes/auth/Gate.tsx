import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut, useAuth } from '../../lib/auth';
import { setNext } from '../../app/next';
import { useCanCreateSpace } from '../../lib/createSpace';
import { AuthScreen } from './AuthScreen';
import { APP_HOST } from '../../lib/spaceHost';
import s from './AuthScreen.module.css';

/** Saves where the member was going, then opens sign in. */
export function SendToSignIn({ from }: { from: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    setNext(from);
    navigate('/signin', { replace: true });
  }, [from, navigate]);
  return null;
}

/** Shown while the session or the member's Spaces load: the launch splash stays in view. */
export function Waiting() {
  return <div aria-busy="true" style={{ minHeight: '100vh', background: 'var(--surface)' }} />;
}

/** Signed in, but not in any Space yet: they need an invite link. */
export function NoSpace() {
  const auth = useAuth();
  const navigate = useNavigate();
  const canCreate = useCanCreateSpace(true).data === true;
  return (
    <AuthScreen
      documentTitle="You're signed in"
      title="You're signed in"
      lead="To join WMT, open the invite link you were sent. If you don't have one, ask the WMT team."
      footer={<a href="/contact">Contact WMT</a>}
    >
      {auth.user?.email && <p className={s.lead}>Signed in as {auth.user.email}</p>}
      <div className={s.actions}>
        {canCreate && <button type="button" className={s.button} onClick={() => navigate('/spaces/new')}>Start your own Space</button>}
        <button
          type="button"
          className={`${s.button} ${s.glassButton}`}
          onClick={async () => {
            await signOut();
            navigate('/signin', { replace: true });
          }}
        >
          Sign out
        </button>
      </div>
    </AuthScreen>
  );
}

/** The member asked to delete their account (G-10): it is being deleted; nothing else opens. */
export function AccountDeleting() {
  const navigate = useNavigate();
  return (
    <AuthScreen
      documentTitle="Account being deleted"
      title="Your account is being deleted"
      lead="You asked to delete your WMT account. It and everything in it will be gone within a day."
      footer={<a href="/contact">Contact WMT</a>}
    >
      <div className={s.actions}>
        <button
          type="button"
          className={`${s.button} ${s.glassButton}`}
          onClick={async () => {
            await signOut();
            navigate('/signin', { replace: true });
          }}
        >
          Sign out
        </button>
      </div>
    </AuthScreen>
  );
}

/**
 * MT-08: signed in on a Space's own address, but not a member there. The same words whether or not that Space exists,
 * so an address can't be used to find out which ones do.
 */
export function NotThisSpace({ elsewhere }: { elsewhere: boolean }) {
  const navigate = useNavigate();
  return (
    <AuthScreen documentTitle="Not your Space" title="You're not in this Space" lead="Check the address, or open the invite link you were sent.">
      <div className={s.actions}>
        {elsewhere && <a className={s.button} href={`https://${APP_HOST}/today`}>Open my Space</a>}
        <button
          type="button"
          className={`${s.button} ${s.glassButton}`}
          onClick={async () => {
            await signOut();
            navigate('/signin', { replace: true });
          }}
        >
          Sign out
        </button>
      </div>
    </AuthScreen>
  );
}

/** A build without Supabase settings (local dev without .env). Previews and production always have them. */
export function NotConfigured() {
  return (
    <AuthScreen
      documentTitle="Not connected"
      title="Not connected"
      lead="This copy of the app has no database settings, so nobody can sign in. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local."
    />
  );
}

/** Something failed loading the member's Spaces. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <AuthScreen documentTitle="Something went wrong" title="Something went wrong" lead="We couldn't load your Space. Check your connection and try again.">
      <div className={s.actions}>
        <button type="button" className={s.button} onClick={onRetry}>
          Try again
        </button>
      </div>
    </AuthScreen>
  );
}

/** How long a connection has to hold before the Reconnecting screen tries again by itself. */
const STEADY_MS = 1500;

/**
 * SESS-01: the member is signed in, but the app couldn't reach Supabase to carry on. It carries on by itself when the
 * connection is back. A reload starts a fresh attempt; the client would otherwise wait a minute after a failed one.
 */
export function Reconnecting() {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // A connection that comes and goes shouldn't reload the page each time: wait until it has held for a moment.
    let held: number | undefined;
    const back = () => { window.clearTimeout(held); held = window.setTimeout(() => window.location.reload(), STEADY_MS); };
    const gone = () => window.clearTimeout(held);
    window.addEventListener('online', back);
    window.addEventListener('offline', gone);
    return () => { gone(); window.removeEventListener('online', back); window.removeEventListener('offline', gone); };
  }, []);
  return (
    <AuthScreen documentTitle="Reconnecting" title="Reconnecting…" lead="You're still signed in. WMT will open as soon as we can reach it.">
      <div className={s.actions}>
        <button type="button" className={s.button} onClick={() => window.location.reload()}>
          Try again
        </button>
        <button
          type="button"
          className={`${s.button} ${s.glassButton}`}
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            await signOut();
            navigate('/signin', { replace: true });
          }}
        >
          {leaving ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </AuthScreen>
  );
}
