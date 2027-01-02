import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { leftByChoice, signOut } from '../../lib/auth';
import { setNext } from '../../app/next';
import { signedInHere } from '../../lib/auth/storage';
import { adhkaarOnThisPhone } from '../../lib/adhkaarOpen';
import { AuthScreen } from './AuthScreen';
import { askServer, openAfresh } from '../../lib/reload';
import { APP_HOST } from '../../lib/spaceHost';
import s from './AuthScreen.module.css';

/** Saves where the member was going, then opens sign in. */
export function SendToSignIn({ from }: { from: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!leftByChoice()) setNext(from);
    navigate('/signin', { replace: true });
  }, [from, navigate]);
  return null;
}

/** Shown while the session or the member's Spaces load: the launch splash stays in view. */
export { Waiting } from './Waiting';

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
    <AuthScreen documentTitle="Not your group" title="You're not in this group" lead="Check the address, or open the invite link you were sent.">
      <div className={s.actions}>
        {elsewhere && <a className={s.button} href={`https://${APP_HOST}/today`}>Open my group</a>}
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

/** ADHKAAR: the one part of WMT that works with no connection at all, from the screens that say there isn't one. */
function SayAdhkaar() {
  const navigate = useNavigate();
  if (import.meta.env.VITE_ADHKAAR !== 'true' || !signedInHere() || !adhkaarOnThisPhone()) return null;
  return <button type="button" className={`${s.button} ${s.glassButton}`} onClick={() => navigate('/grow/adhkaar')}>Say your adhkaar</button>;
}

/** Something failed loading the member's Spaces. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <AuthScreen documentTitle="Something went wrong" title="Something went wrong" lead="We couldn't load WMT. Check your connection and try again.">
      <div className={s.actions}>
        <button type="button" className={s.button} onClick={onRetry}>
          Try again
        </button>
        <SayAdhkaar />
      </div>
    </AuthScreen>
  );
}

/** How long a connection has to hold before the Reconnecting screen tries again by itself. */
const STEADY_MS = 1500;

/** While the Reconnecting screen is in view, it asks this often whether WMT can be reached. */
const ASK_EVERY_MS = 10_000;
/** WMT can answer while the sign-in service still doesn't. Then opening leads back here, so by itself it's once a minute. */
const OPEN_EVERY_MS = 60_000;
const OPENED = 'wmt.reconnect-opened';
async function openByItself() {
  try {
    if (Date.now() - Number(window.sessionStorage.getItem(OPENED) ?? 0) < OPEN_EVERY_MS) return;
  } catch {
    return; // Nowhere to keep count, so her own tap opens it.
  }
  // Asked here, as openAfresh() doesn't ask in the installed app: that one opens with no line, back to this screen.
  if ((await askServer()) === 'none') return;
  window.sessionStorage.setItem(OPENED, String(Date.now()));
  await openAfresh();
}

/**
 * SESS-01: the member is signed in, but the app couldn't reach Supabase to carry on. It carries on by itself when the
 * connection is back. A reload starts a fresh attempt; the client would otherwise wait a minute after a failed one.
 */
export function Reconnecting({ carriesOn = false }: { /** The app goes on by itself when its reads come, so it isn't opened afresh. */ carriesOn?: boolean }) {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  const [trying, setTrying] = useState(false);
  const [noLine, setNoLine] = useState(false);
  async function again() {
    setTrying(true);
    setNoLine(false);
    if (await openAfresh()) return;
    setTrying(false);
    setNoLine(true);
  }
  useEffect(() => {
    if (carriesOn || leaving) return undefined;
    // A connection that comes and goes shouldn't reload the page each time: wait until it has held for a moment.
    let held: number | undefined;
    const back = () => { window.clearTimeout(held); held = window.setTimeout(() => void openByItself(), STEADY_MS); };
    const gone = () => window.clearTimeout(held);
    // A phone often says it's online before the line really works, so one try isn't enough: ask while she's looking.
    const asking = window.setInterval(() => { if (document.visibilityState === 'visible') void openByItself(); }, ASK_EVERY_MS);
    window.addEventListener('online', back);
    window.addEventListener('offline', gone);
    return () => { gone(); window.clearInterval(asking); window.removeEventListener('online', back); window.removeEventListener('offline', gone); };
  }, [carriesOn, leaving]);
  return (
    <AuthScreen documentTitle="Reconnecting" title="Reconnecting…" lead="You're still signed in. WMT will open as soon as we can reach it.">
      <div className={s.actions}>
        <button type="button" className={s.button} disabled={trying} onClick={() => void again()}>
          {trying ? 'Trying…' : 'Try again'}
        </button>
        <SayAdhkaar />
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
        {noLine && <p className={s.error} role="alert">No connection. Check your internet and try again.</p>}
      </div>
    </AuthScreen>
  );
}
