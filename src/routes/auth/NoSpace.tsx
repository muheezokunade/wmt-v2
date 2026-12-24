import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { signOut, useAuth } from '../../lib/auth';
import { nextInvite } from '../../app/next';
import { JOIN_DIRECT_WHY, JoinDirectError, joinOpenSeason, keepJoinEmail, keepJoinIntent, PLACE_NEEDED_FOR, PLACE_NEEDED_NEXT, readJoinIntent, type JoinDirectFailure } from '../../lib/joinDirect';
import { joinWhen, useJoinOpen } from '../../lib/joinOpen';
import { onboardingRead } from '../../lib/onboarding';
import { mySpacesKey } from '../../lib/spaces';
import { profileKey } from '../../lib/you';
import { useCanCreateSpace } from '../../lib/createSpace';
import { AuthScreen } from './AuthScreen';
import s from './AuthScreen.module.css';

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
  // She asked to join from the Join page ("Open the app"): no other step after signing in. Not over an invite link.
  const [asked] = useState(() => !failed && Boolean(readJoinIntent()) && !nextInvite());
  // FIRST-MINUTES (#27, 23 Dec): she is being joined from the first moment, so she never sees the choice flash past. The
  // database says no if sign-ups are closed; this doesn't wait to ask that first.
  const [busy, setBusy] = useState(asked && (!join.known || join.open));
  const [failure, setFailure] = useState<JoinDirectFailure | null>(failed);
  const tried = useRef(false);
  const userId = auth.user?.id ?? null;

  const joinNow = useCallback(async (byItself = false) => {
    setBusy(true);
    setFailure(null);
    try {
      const spaceId = await joinOpenSeason();
      // The app opens in WMT, and the welcome steps start by themselves. Everything at once, so the gate knows where she
      // goes and no empty Today shows on the way.
      // JOIN-ANSWERS: joining may have filled in the name from the saved place, so the profile read before it is out of date.
      if (userId) await Promise.all([
        queryClient.prefetchQuery(onboardingRead(spaceId, userId)),
        queryClient.invalidateQueries({ queryKey: profileKey(userId), refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: mySpacesKey(userId) }),
      ]);
      navigate('/today', { replace: true });
    } catch (cause) {
      const reason = cause instanceof JoinDirectError ? cause.reason : 'unknown';
      // Closed after all, and she tapped nothing here: the screen already says when they open.
      if (!byItself || reason !== 'season_unavailable') setFailure(reason);
    } finally {
      setBusy(false);
    }
  }, [navigate, queryClient, userId]);

  // Closed when she got here: joined when they open, if she is still on this screen.
  useEffect(() => {
    if (!asked || (join.known && !join.open)) { tried.current = false; return; }
    if (tried.current) return;
    tried.current = true;
    void joinNow(true);
  }, [asked, join.known, join.open, joinNow]);

  const open = !join.closed || busy;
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
