import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { signOut, useAuth } from '../../lib/auth';
import { nextInvite, setNext } from '../../app/next';
import { useOffline } from '../../app/useOffline';
import { JOIN_DIRECT_WHY, JoinDirectError, joinOpenSeason, keepJoinEmail, keepJoinIntent, PLACE_NEEDED_FOR, PLACE_NEEDED_NEXT, readJoinIntent, type JoinDirectFailure } from '../../lib/joinDirect';
import { joinWhen, useJoinOpen } from '../../lib/joinOpen';
import { mySpacesKey } from '../../lib/spaces';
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

/** M-01: a word after this long, the same as the start page's (index.html). */
const WORD_MS = 5000;

/** Shown while the session or the member's Spaces load. Usually too short to see; a slow connection gets a word. */
export function Waiting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), WORD_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return slow ? <StillOpening /> : <div aria-busy="true" style={{ minHeight: '100vh', background: 'var(--surface)' }} />;
}

export function StillOpening() {
  return <AuthScreen documentTitle="Still opening" title="Still opening…" lead={<span role="status">This is taking longer than usual. It opens by itself when it&apos;s ready.</span>} />;
}

/**
 * Signed in, but not in any group yet. JOIN-DIRECT (#27, 22 Dec): while sign-ups are open, one main button joins WMT 2027,
 * and someone who tapped "Open the app" after saving a place is joined without even that. While they're closed, it says
 * when they open. An invite link she opened wins: it is taken where it leads, not here.
 */
export function NoSpace({ failed = null }: { failed?: JoinDirectFailure | null } = {}) {
  const auth = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canCreate = useCanCreateSpace(true).data === true;
  const join = useJoinOpen(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<JoinDirectFailure | null>(failed);
  const tried = useRef(false);
  const userId = auth.user?.id ?? null;

  const joinNow = useCallback(async () => {
    setBusy(true);
    setFailure(null);
    try {
      await joinOpenSeason();
      // The app opens in WMT, and the welcome steps start by themselves.
      if (userId) await queryClient.invalidateQueries({ queryKey: mySpacesKey(userId) });
      navigate('/today', { replace: true });
    } catch (cause) {
      setFailure(cause instanceof JoinDirectError ? cause.reason : 'unknown');
    } finally {
      setBusy(false);
    }
  }, [navigate, queryClient, userId]);

  // She asked to join from the Join page ("Open the app"): no other step after signing in. Not over an invite link.
  useEffect(() => {
    if (tried.current || !join.known || !join.open || !readJoinIntent() || nextInvite()) return;
    tried.current = true;
    void joinNow();
  }, [join.known, join.open, joinNow]);

  const open = join.open;
  // #750 UX pass: when her email has no saved place, that is the whole point of the screen, so it opens with it.
  const placeNeeded = failure === 'place_needed';
  return (
    <AuthScreen
      documentTitle="You're signed in"
      title="You're signed in"
      lead={
        placeNeeded
          ? undefined
          : open
          ? 'Join WMT 2027 to set your goals and start. If you were sent an invite link, you can open that instead.'
          : `Sign-ups for WMT 2027 open ${joinWhen()}. If you were sent an invite link, open it to join now.`
      }
      footer={<a href="/contact">Contact WMT</a>}
    >
      {auth.user?.email && !placeNeeded && <p className={s.lead}>Signed in as {auth.user.email}</p>}
      {placeNeeded ? (
        <div role="alert">
          {auth.user?.email ? (
            <p className={s.lead}>
              {PLACE_NEEDED_FOR}
              <br />
              <strong className={s.address}>{auth.user.email}</strong>
            </p>
          ) : null}
          <p className={s.lead}>{auth.user?.email ? PLACE_NEEDED_NEXT : JOIN_DIRECT_WHY.place_needed}</p>
        </div>
      ) : failure ? (
        <p className={s.lead} role="alert">{JOIN_DIRECT_WHY[failure]}</p>
      ) : null}
      <div className={s.actions}>
        {open && failure === 'place_needed' ? (
          <>
            {/* #750 review: the Join form starts with this email filled in. */}
            <a className={s.button} href="/join/2027" onClick={() => { keepJoinIntent(); if (auth.user?.email) keepJoinEmail(auth.user.email); }}>
              Save my place
            </a>
            {/* Saved it with another email? Sign out and sign in with that one; the wish to join is kept. */}
            <button
              type="button"
              className={`${s.button} ${s.glassButton}`}
              onClick={async () => {
                keepJoinIntent();
                await signOut();
                navigate('/signin', { replace: true });
              }}
            >
              Use a different account
            </button>
          </>
        ) : open ? (
          <button type="button" className={s.button} disabled={busy} onClick={() => void joinNow()}>
            {busy ? 'Joining…' : 'Join WMT 2027'}
          </button>
        ) : null}
        {canCreate && (
          <button type="button" className={`${s.button} ${s.glassButton}`} onClick={() => navigate('/spaces/new')}>
            Start your own group
          </button>
        )}
        {!(open && failure === 'place_needed') && (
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
        )}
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

/** Something failed loading the member's Spaces. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <AuthScreen documentTitle="Something went wrong" title="Something went wrong" lead="We couldn't load WMT. Check your connection and try again.">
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
  const offline = useOffline();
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
    <AuthScreen
      documentTitle={offline ? "You're offline" : 'Reconnecting'}
      title={offline ? "You're offline" : 'Reconnecting…'}
      lead={<span role="status">{offline ? "You're still signed in. WMT will open when your connection is back." : "You're still signed in. WMT will open as soon as we can reach it."}</span>}
    >
      <div className={s.actions}>
        <button type="button" className={s.button} onClick={() => window.location.reload()}>
          Try again
        </button>
        {/* Not while offline: they couldn't sign back in, and ticks may still be waiting to be sent. */}
        {(!offline || leaving) && (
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
        )}
      </div>
    </AuthScreen>
  );
}
