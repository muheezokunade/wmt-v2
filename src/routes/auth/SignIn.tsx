import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { SignInError, googleClientId, leavingDone, loadGoogleScript, makeNonce, sendCode, signInWithGoogle, signInWithGoogleIdToken, useAuth } from '../../lib/auth';
import { INTERACTIVE_EVENT, prepareCaptcha } from '../../lib/auth/turnstile';
import { nextInvite, peekNext } from '../../app/next';
import { inviteStatus } from '../../lib/spaces';
import { useQuery } from '@tanstack/react-query';
import { WHY } from './inviteWords';
import { errorId, useFormErrors } from '../../components/ui';
import { GoogleG } from '../../components/GoogleG';
import { OpenOutside } from '../../components/OpenOutside';
import { inAppBrowser, signInAddress } from '../../lib/inAppBrowser';
import { AuthScreen } from './AuthScreen';
import { joinWhen, useJoinOpen } from '../../lib/joinOpen';
import { JOIN_SEASON, clearJoinEmail, keepJoinIntent, readJoinEmail, readJoinIntent } from '../../lib/joinDirect';
import { CODE_LENGTH, EMAIL_REFUSED, JOIN_URL, emailResting, holdResendUntil, pendingEmail, restEmail, savePendingEmail, sendCodeMessage, signInMessage } from './signInMessages';
import s from './AuthScreen.module.css';
import { reportError } from '../../lib/monitoring';
import { WatchHow } from '../../components/HowTo';
import { movedHere } from '../../lib/movedHere';

/** Sign in, step 1: email, then an 8-digit email code or Google (07 C20; canvas SignIn). */
export function Component() {
  const auth = useAuth();
  const navigate = useNavigate();
  const join = useJoinOpen();
  // OPEN-OUTSIDE: opened from another app's browser, where the place was saved. The wish to join comes with the link.
  const [fromApp] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get('join') === JOIN_SEASON;
    if (asked) keepJoinIntent();
    return asked;
  });
  const [inApp] = useState(inAppBrowser);
  // #750 UX pass: straight from "Open the app" on the Join page, the email she just saved her place with is filled in.
  const [email, setEmail] = useState(() => pendingEmail()?.email ?? (readJoinIntent() ? readJoinEmail() : ''));
  useEffect(() => clearJoinEmail(), []);
  useEffect(() => leavingDone(), []);
  const [busy, setBusy] = useState<'code' | 'google' | null>(null);
  const [failed, setError] = useState<string | null>(null);
  // EMAIL-LIMIT: the mail service refused this address a moment ago. Its button rests; Google is the way in.
  const resting = emailResting(email.trim().toLowerCase());
  const error = failed ?? (resting ? EMAIL_REFUSED : null);
  // M-68: say it's an invite, and whether the link works, before she signs in.
  const [inviteCode] = useState(nextInvite);
  const [sentHere] = useState(() => peekNext('') !== '');
  // MOVED-HERE: sent on from an old address on the main address.
  const [moved] = useState(movedHere);
  const invite = useQuery({
    queryKey: ['invite-status', inviteCode],
    enabled: Boolean(inviteCode),
    retry: false,
    queryFn: () => inviteStatus(inviteCode!),
  }).data;
  const badInvite = invite && invite.status !== 'ok' ? WHY[invite.status] : null;
  const invited = Boolean(inviteCode) && !badInvite;
  const { errors, form } = useFormErrors();
  const wrongEmail = errors['signin-email'];
  // JOIN-DIRECT: she tapped "Open the app" after saving her place. Signing in joins her (an invite link wins).
  const joining = !invited && (fromApp || Boolean(readJoinIntent()));
  const outside = signInAddress(inviteCode, joining);
  // P1 (15 Dec): start the Turnstile check now, so the token is ready before the tap.
  useEffect(() => prepareCaptcha(), []);
  // 21 Dec: when Cloudflare wants "Verify you are human" ticked, say so beside the button and bring it into view.
  const [verify, setVerify] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (event: Event) => {
      const needed = Boolean((event as CustomEvent<{ needed: boolean }>).detail?.needed);
      setVerify(needed);
      if (needed) anchor.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    };
    window.addEventListener(INTERACTIVE_EVENT, on);
    return () => window.removeEventListener(INTERACTIVE_EVENT, on);
  }, []);

  // B-17 route D: Google's own button, when this build has it on. Until Google's script is in and its button is
  // drawn, and wherever it never is, today's button stays.
  const clientId = googleClientId();
  const googleSlot = useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = useState(false);
  useEffect(() => {
    if (!clientId || inApp) return;
    let alive = true;
    let google: Awaited<ReturnType<typeof loadGoogleScript>> | null = null;
    // A new nonce for every attempt: Google signs its hash into the token, and Supabase checks the raw value.
    const arm = async () => {
      const nonce = await makeNonce();
      if (!alive || !google) return;
      google.initialize({
        client_id: clientId,
        nonce: nonce.hashed,
        ux_mode: 'popup',
        itp_support: true,
        use_fedcm_for_button: true,
        context: 'signin',
        callback: (response) => {
          if (!response.credential) return;
          setBusy('google');
          setError(null);
          signInWithGoogleIdToken(response.credential, nonce.raw).catch((err: unknown) => {
            if (!alive) return;
            setError(signInMessage(err));
            setBusy(null);
            void arm();
          });
        },
      });
    };
    loadGoogleScript()
      .then(async (id) => {
        google = id;
        await arm();
        if (!alive || !googleSlot.current) return;
        id.renderButton(googleSlot.current, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', width: 320 });
        setGoogleReady(true);
      })
      .catch(() => {
        // Blocked, failed or too slow: today's button stays.
      });
    return () => {
      alive = false;
    };
  }, [clientId, inApp]);

  if (auth.status === 'signed-in') return <Navigate to={peekNext()} replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) return;
    setBusy('code');
    setError(null);
    try {
      await sendCode(address);
      savePendingEmail(address);
      navigate('/signin/code');
    } catch (err) {
      // "Ask again in N seconds" means a code already went to this address, perhaps from a send that
      // looked like it failed (a 504). Go to the code screen and hold the resend for that long.
      if (err instanceof SignInError && err.kind === 'wait') {
        savePendingEmail(address);
        if (err.retryAfter) holdResendUntil(Date.now() + err.retryAfter * 1000);
        navigate('/signin/code');
        return;
      }
      if (err instanceof SignInError && err.kind === 'email-refused') {
        // Tells Muheez (Sentry emails once for a new problem). Auth's words only: never the address.
        reportError(new Error('Sign-in codes: the mail service refused an email'));
        restEmail(address);
      }
      setError(sendCodeMessage(err));
      setBusy(null);
    }
  }

  async function onGoogle() {
    setBusy('google');
    setError(null);
    try {
      await signInWithGoogle(joining ? email.trim().toLowerCase() : undefined);
    } catch (err) {
      setError(signInMessage(err));
      setBusy(null);
    }
  }

  return (
    <AuthScreen
      documentTitle="Sign in"
      title={invited ? 'You’ve been invited' : joining ? 'Join WMT 2027' : 'As salaamu alaykum'}
      // P-48: a hyphen that can't break, so "8-" never ends a line on its own.
      lead={
        invited
          ? `Sign in to join ${invite?.status === 'ok' ? invite.name : 'your group'}. New here? Signing in makes your account.`
          : joining
          ? `Sign in to join, with Google or the email you saved your place with. New here? Signing in makes your account.`
          : moved
          ? `WMT has moved here. Use the same email as before. There’s no password now: use Google, or get your ${CODE_LENGTH}‑digit code by email.`
          : inApp
          ? `${sentHere ? 'Sign in to continue.' : 'Welcome back.'} Use Google in Chrome or Safari, or get your ${CODE_LENGTH}‑digit code by email here.`
          : `${sentHere ? 'Sign in to continue.' : 'Welcome back.'} Use Google, or get your ${CODE_LENGTH}‑digit code by email.`
      }
      footer={
        <>
          {/* HOWTO-VIDEOS: how signing in works, for someone not signed in yet (white on the photo, as the footer's links). */}
          <WatchHow id="01-signing-in" label="Watch: signing in (52s)" />
        </>
      }
    >
      {badInvite && (
        <p className={s.error} role="alert">
          {badInvite} Already a member? Sign in below.
        </p>
      )}
      {/* F-06 (#259): Google first. Every email code comes out of a small shared allowance (Resend Free),
          and Google sign-in needs none. */}
      <div className={s.actions}>
        {clientId && <div ref={googleSlot} className={s.googleSlot} data-google-button={googleReady ? 'ready' : 'waiting'} hidden={!googleReady || busy !== null} />}
        {googleReady && busy === 'google' && <p className={s.codeTip} role="status">Signing you in…</p>}
        {inApp ? (
          <OpenOutside browser={inApp} address={outside} button={s.button} plainButton={`${s.button} ${s.glassButton}`} />
        ) : !googleReady && (
          <button type="button" className={`${s.button} ${s.google}`} disabled={busy !== null} onClick={onGoogle}>
            <GoogleG />
            {busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
          </button>
        )}
      </div>
      <p className={s.or}>or use your email</p>
      <form onSubmit={onSubmit} {...form}>
        <label className={s.field} htmlFor="signin-email">
          <span className={s.label}>Email</span>
          <input
            id="signin-email"
            className={s.input}
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (failed === EMAIL_REFUSED) setError(null);
            }}
          />
        </label>
        {wrongEmail && <p id={errorId('signin-email')} className={s.error}>{wrongEmail}</p>}
        <div ref={anchor} className={s.captcha} data-turnstile-anchor="" />
        {verify && (
          <p className={s.verifyHint} role="status">
            Tick “Verify you are human” above, then we’ll send your code.
          </p>
        )}
        {error && !wrongEmail && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          {/* M-67: filled like Google's. As clear glass it read as a second empty field in Dawn, and as switched off in Plain. */}
          <button type="submit" className={s.button} disabled={busy !== null || resting}>
            {busy === 'code' ? (verify ? 'Waiting for the tick above…' : 'Sending…') : 'Send me a code'}
          </button>
        </div>
      </form>
      {/* EVENTS (onboarding, Reviewer 20 Dec): straight under the sign-in options, how a new person signs up. Not for someone
          with a working invite: signing in is how she joins. */}
      {!invited && !joining && (
        <div className={s.newHere}>
          <p className={s.newHereText}>New to WMT?</p>
          <a className={`${s.button} ${s.glassButton}`} href={JOIN_URL}>
            {join.closed ? `Sign-ups open ${joinWhen()}` : 'Join WMT 2027'}
          </a>
        </div>
      )}
    </AuthScreen>
  );
}
