import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { signInWithGoogle, signOut, useAuth } from '../../lib/auth';
import { nextInvite } from '../../app/next';
import { JOIN_DIRECT_WHY, JoinDirectError, clearJoinIntent, joinOpenSeason, keepJoinEmail, keepJoinIntent, PLACE_NEEDED_FOR, PLACE_NEEDED_NEXT, readJoinIntent, readPlaceEmail, sameMailbox, type JoinDirectFailure } from '../../lib/joinDirect';
import { inAppBrowser } from '../../lib/inAppBrowser';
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
      // NO-MEMBERSHIP (Reviewer, #830 25 Dec): she tapped Join and has no saved place. The page already named her email, so
      // the form opens with it, without a refusal in between. From the Join page (byItself) she expected a place: she's told.
      if (!byItself && reason === 'place_needed') {
        keepJoinIntent();
        if (auth.user?.email) keepJoinEmail(auth.user.email);
        navigate('/join/2027');
        return;
      }
      // Closed after all, and she tapped nothing here: the screen already says when they open.
      if (!byItself || reason !== 'season_unavailable') setFailure(reason);
    } finally {
      setBusy(false);
    }
  }, [auth.user?.email, navigate, queryClient, userId]);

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
  // NO-MEMBERSHIP: say which email has no membership, so a member signed in with another one knows to change it, and someone
  // who never had one knows to join. Not while she's being joined from the Join page: she sees "Joining…" as before.
  const email = auth.user?.email ?? null;
  const plain = !asked && !placeNeeded;
  // Join was refused (removed, switched off, closed…): only the first sentence, the reason and the buttons, so "Join WMT 2027"
  // isn't said above "you can't join". A dropped connection isn't a refusal.
  const refused = Boolean(failure) && failure !== 'network' && failure !== 'unknown';
  // A refusal trying again won't change (removed, switched off, being deleted): no Join button under it (Reviewer, #830 06:12).
  const final = failure === 'removed' || failure === 'deactivated' || failure === 'deletion_requested' || failure === 'other_account';
  // WRONG-EMAIL (Muheez, 29 Dec): she saved her place with one email and Google came back with another. The way in is the
  // email that has the place, so she never starts a second one by mistake; a typo in it still has a way round. The same Gmail
  // mailbox spelled with other dots isn't another email: Google would only bring her back here with the same spelling.
  const [place] = useState(readPlaceEmail);
  const wrongEmail = placeNeeded && email !== null && Boolean(place) && !sameMailbox(place, email);
  async function toPlace() {
    setBusy(true);
    try {
      keepJoinIntent();
      keepJoinEmail(place);
      await signOut();
      // Google opens on that account by itself when it's a Gmail address; any other goes to the sign-in page, filled in.
      // Inside another app Google refuses her, and the sign-in page says how to open Chrome or Safari.
      if (/@g(?:oogle)?mail\.com$/.test(place) && !inAppBrowser()) await signInWithGoogle(place);
      else navigate('/signin', { replace: true });
    } catch {
      navigate('/signin', { replace: true });
    }
  }
  const already = 'Already a member? Sign in with the email you used before.';
  return (
    <AuthScreen
      documentTitle="You're signed in"
      title="You're signed in"
      lead={
        placeNeeded
          ? undefined
          : plain
          ? <>There’s no active WMT membership with {email ? <strong className={s.address}>{email}</strong> : 'this account'}.</>
          : open
          ? 'Join WMT 2027 to set your goals and start. If you were sent an invite link, you can open that instead.'
          : `Sign-ups for WMT 2027 open ${joinWhen()}. If you were sent an invite link, open it to join now.`
      }
      footer={<a href="/contact">Contact WMT</a>}
    >
      {plain && refused ? null : plain ? (
        <p className={s.lead}>
          {open
            ? `${already} New here, or never had a membership? Join WMT 2027. If you were sent an invite link, open that instead.`
            : `${already} Sign-ups for WMT 2027 open ${joinWhen()}. If you were sent an invite link, open it to join now.`}
        </p>
      ) : auth.user?.email && !placeNeeded ? <p className={s.lead}>Signed in as {auth.user.email}</p> : null}
      {wrongEmail ? (
        <div role="alert">
          <p className={s.lead}>
            Your place is saved with
            <br />
            <strong className={s.address}>{place}</strong>
          </p>
          <p className={s.lead}>
            You signed in with
            <br />
            <strong className={s.address}>{email}</strong>
          </p>
          <p className={s.lead}>Use the first one, so you have one account with your place in it.</p>
        </div>
      ) : placeNeeded ? (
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
        {open && wrongEmail ? (
          <>
            <button type="button" className={s.button} disabled={busy} onClick={() => void toPlace()}>
              {busy ? 'One moment…' : 'Sign in with the first one'}
            </button>
            <a className={`${s.button} ${s.glassButton}`} href="/join/2027" onClick={() => { clearJoinIntent(); keepJoinIntent(); if (email) keepJoinEmail(email); }}>
              That email was a mistake
            </a>
          </>
        ) : open && failure === 'place_needed' ? (
          <>
            {/* #750 review: the Join form starts with this email filled in. */}
            <a className={s.button} href="/join/2027" onClick={() => { clearJoinIntent(); keepJoinIntent(); if (auth.user?.email) keepJoinEmail(auth.user.email); }}>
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
        ) : open && !final ? (
          <button type="button" className={s.button} disabled={busy} onClick={() => void joinNow()}>
            {busy ? 'Joining…' : 'Join WMT 2027'}
          </button>
        ) : null}
        {!(open && failure === 'place_needed') && (
          <button
            type="button"
            className={`${s.button} ${s.glassButton}`}
            onClick={async () => {
              await signOut();
              navigate('/signin', { replace: true });
            }}
          >
            {plain ? 'Use a different account' : 'Sign out'}
          </button>
        )}
        {canCreate && (
          <button type="button" className={`${s.button} ${s.glassButton}`} onClick={() => navigate('/spaces/new')}>
            Start your own group
          </button>
        )}
      </div>
    </AuthScreen>
  );
}
