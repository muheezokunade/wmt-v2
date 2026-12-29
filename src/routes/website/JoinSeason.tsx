import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { setNext } from '../../app/next';
import { GoogleG } from '../../components/GoogleG';
import { OpenOutside } from '../../components/OpenOutside';
import { FieldError } from '../../components/ui';
import { signInWithGoogle } from '../../lib/auth';
import { inAppBrowser, joinAddress, signInAddress } from '../../lib/inAppBrowser';
import { isSignInSaved } from '../../lib/supabase';

type FieldProblems = Partial<Record<'name' | 'phone' | 'email', string>>;
import {
  focusOptions,
  joinGroupLink,
  normalizeWhatsapp,
  registerSeason,
} from '../../lib/seasonJoin';
import { eventWhen } from '../../lib/eventWhen';
import { readFriendCode } from '../../lib/friendCode';
import { clearJoinEmail, clearJoinIntent, isGmail, keepJoinEmail, keepJoinIntent, keepPlaceEmail, readJoinEmail, readPlaceEmail, savedPlace } from '../../lib/joinDirect';
import { JOIN_NOW_URL, beforeLaunch, joinSoon, joinWhen, oldSignUpOpen, useJoinOpen } from '../../lib/joinOpen';
import { useUpcoming } from '../../lib/publicEvents';
import { imageSet } from './imageSet';
import { Footer, SiteNav } from './WebsitePage';
import s from './Website.module.css';

/** JOIN-SWITCH (Muheez, 22 Dec): what /join/2027 says until sign-ups open at launch. */
function OpeningSoon() {
  const [next] = useUpcoming(1);
  const friend = readFriendCode();
  return (
    <>
      <p>WMT 2027</p>
      <h1>Sign-ups open {joinWhen()}</h1>
      {friend ? (
        <p className={s.notice}>
          Your friend’s invite is saved on this device. To join with it, open their link again once sign-ups open.
        </p>
      ) : (
        <p>WMT opens to everyone then, on this page.</p>
      )}
      {oldSignUpOpen() && <>
        <p>Don’t want to wait? Sign up today on our current site.</p>
        <a className={s.button} href={JOIN_NOW_URL}>Sign up today</a>
      </>}
      {next && (
        <>
          <p>Or come and meet us first. {eventWhen(next.starts_at)}:</p>
          <Link className={s.ghost} to={'/events/' + next.key}>{next.title}</Link>
        </>
      )}
      <p>Already saved your place? It’s safe, and there’s nothing else to do.</p>
      <p className={s.center}>
        Already a member? <Link to="/signin">Sign in</Link> · <Link to="/privacy">Privacy</Link>
      </p>
    </>
  );
}

export function JoinSeason({ preview = false }: { preview?: boolean }) {
  const { season = '2027' } = useParams();
  // SIGNUP-NEXT: a place saved on this phone today and not joined yet: back to "Your place is saved", not the form.
  const [kept] = useState(() => savedPlace());
  const restored = kept?.season === season;
  const [step, setStep] = useState(restored ? 3 : 1);
  // #750 review: from "Save my place" in the app, the email she is signed in with is already filled in.
  const [details, setDetails] = useState(() => ({ name: '', email: readJoinEmail() || (restored ? readPlaceEmail() : ''), phone: '' }));
  useEffect(() => clearJoinEmail(), []);
  const [focus, setFocus] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldProblems>({});
  const [busy, setBusy] = useState(false);
  const [event] = useUpcoming(1);
  const join = useJoinOpen(true);
  // The database said no after the form was filled in: closed since the page was opened.
  const [refused, setRefused] = useState(false);
  // No answer isn't a no: the form opens, and the database has the last word when she sends it.
  const open = (!join.closed || preview) && !refused;
  const savedEmail = details.email.trim().toLowerCase();
  function keepForTheApp() {
    keepJoinIntent(season);
    if (savedEmail) {
      keepJoinEmail(savedEmail);
      keepPlaceEmail(savedEmail);
    }
  }
  // GOOGLE-FIRST (Muheez, 29 Dec): straight to Google from here, without the sign-in page in between.
  async function withGoogle() {
    setError('');
    setBusy(true);
    keepForTheApp();
    setNext('/today');
    try {
      await signInWithGoogle(savedEmail);
    } catch {
      setError('Google didn’t open. Try again, or get a code by email.');
      setBusy(false);
    }
  }
  // OPEN-OUTSIDE: said before she fills anything in, and again where Google's button would be.
  const [inApp] = useState(inAppBrowser);
  const group = joinGroupLink(import.meta.env.VITE_WMT_2027_WHATSAPP_GROUP);
  useEffect(() => {
    document.title = 'Join WMT ' + season;
  }, [season]);
  // The step they were on is gone. On a short screen (the keyboard, or large text) the next one opened with its heading above
  // the screen, and focus was on a button that had become another one, or on nothing.
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  async function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    // LIFE-FIRST (Muheez, 25 Dec): what they want to change comes first, their details second. The same database call.
    if (step === 1) {
      if (!focus.length) {
        setError('Choose at least one thing to work on.');
        document.querySelector<HTMLInputElement>('#join-focus input')?.focus();
        return;
      }
      setStep(2);
      return;
    }
    {
      // UI audit finding 12: each field says what's wrong under it, and the first one gets focus.
      const problems: FieldProblems = {};
      if (!details.name.trim()) problems.name = 'Add your first name.';
      if (!normalizeWhatsapp(details.phone)) problems.phone = 'Add a WhatsApp number, like 0810 000 0000.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) problems.email = 'Check your email address.';
      setFieldErrors(problems);
      const first = (['name', 'phone', 'email'] as const).find((k) => problems[k]);
      if (first) {
        document.getElementById('join-' + first)?.focus();
        return;
      }
    }
    setBusy(true);
    try {
      if (!preview)
        await registerSeason({
          season,
          name: details.name.trim(),
          email: details.email.trim(),
          phone: normalizeWhatsapp(details.phone)!,
          focus,
        });
      // SIGNUP-NEXT: remembered on this phone (the wish to join, with "saved"; the email for this tab only, as before).
      keepJoinIntent(season, Date.now(), true, isGmail(details.email));
      keepPlaceEmail(details.email.trim().toLowerCase());
      setStep(3);
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'registration_closed') {
        setRefused(true);
        return;
      }
      const word = cause instanceof Error ? cause.message : '';
      setError(
        word === 'registration_rate_limited'
          ? 'Too many attempts. Wait a minute and try again.'
          : word === 'robot_check'
            ? 'We couldn’t check this browser just now. Try again in a moment.'
            : 'We couldn’t save your place. Try again in a moment.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.join}>
      <SiteNav />
      <main className={s.joinBody} id="main">
        {season !== '2027' ? (
          <>
            <h1>This season isn’t open</h1>
            <Link className={s.button} to="/join/2027">
              {open ? 'Join WMT 2027' : joinSoon()}
            </Link>
          </>
        ) : !join.known && !preview ? (
          <p role="status">Loading…</p>
        ) : !open ? (
          <OpeningSoon />
        ) : step === 3 ? (
          <>
            <h1 ref={heading} tabIndex={-1}>Your place is saved</h1>
            {beforeLaunch() && <p>Goal-Setting Night is Wednesday 30 December at 8:30pm WAT.</p>}
            {/* JOIN-DIRECT (#27, 22 Dec): straight into the app. Signing in (Google first) puts her in WMT, at Welcome. */}
            {isSignInSaved() ? (
              <>
                <p>You’re signed in already. Open the app to go to your first steps.</p>
                <a className={s.button} href="/today" onClick={keepForTheApp}>Open the app</a>
              </>
            ) : (savedEmail ? !isGmail(savedEmail) : restored && kept?.gmail === false) ? (
              <>
                {/* SIGNUP-NEXT: not a Gmail address, so the code comes first: Google would need a Google account for it. */}
                <p>
                  Next, sign in to start. We’ll send a code to <strong className={s.savedEmail}>{savedEmail || 'the email you saved your place with'}</strong>, so we find your place.
                </p>
                {error && <p className={s.notice} role="alert">{error}</p>}
                <a className={s.button} href="/today" onClick={keepForTheApp}>Get a code by email</a>
                {inApp ? (
                  <OpenOutside browser={inApp} address={signInAddress(null, true)} button={s.ghost} />
                ) : (
                  <button type="button" className={`${s.ghost} ${s.google}`} disabled={busy} onClick={() => void withGoogle()}>
                    <GoogleG />
                    {busy ? 'Opening Google…' : 'Continue with Google'}
                  </button>
                )}
              </>
            ) : (
              <>
                <p>
                  Next, sign in to start. Use the Google account for <strong className={s.savedEmail}>{savedEmail || (restored ? 'the email you saved your place with' : 'the email you just gave')}</strong>, so we find your place.
                </p>
                {error && <p className={s.notice} role="alert">{error}</p>}
                {inApp ? (
                  <OpenOutside browser={inApp} address={signInAddress(null, true)} button={s.button} />
                ) : (
                  <button type="button" className={`${s.button} ${s.google}`} disabled={busy} onClick={() => void withGoogle()}>
                    <GoogleG />
                    {busy ? 'Opening Google…' : 'Continue with Google'}
                  </button>
                )}
                <a className={s.ghost} href="/today" onClick={keepForTheApp}>Get a code by email</a>
              </>
            )}
            {group && (
              <a
                className={s.ghost}
                href={group}
                rel="noreferrer"
                target="_blank"
              >
                Join the WhatsApp group
              </a>
            )}
            {beforeLaunch() && (
              <a className={s.ghost} href="/goal-setting-night.ics">
                Add to my calendar
              </a>
            )}
            {restored && (
              // SIGNUP-NEXT: someone else on this phone, or another email.
              <button type="button" className={s.ghost} onClick={() => { clearJoinIntent(); setDetails({ name: '', email: '', phone: '' }); setStep(1); }}>
                Save a place with another email
              </button>
            )}
            <Link className={s.ghost} to="/">
              Back to WMT
            </Link>
          </>
        ) : (
          <>
            {inApp && step === 1 && !isSignInSaved() && <OpenOutside browser={inApp} address={joinAddress(season)} button={s.button} />}
            <p className={s.stepOf}>
              WMT {season} · Step {step} of 2
            </p>
            <h1 ref={heading} tabIndex={-1}>
              {step === 1 ? `What do you want to change in ${season}?` : 'Save your place'}
            </h1>
            <div className={s.joinPrice}>
              <p className={s.joinLead}>{step === 1 ? 'Choose what matters most. We’ll help you turn it into small daily actions, with a family who checks on you.' : 'So we can match you with a family.'}</p>
            </div>
            <form className={s.form} onSubmit={next} noValidate>
              {step === 2 ? (
                <>
                  {(
                    [
                      ['name', 'First name', null, 'text', 'given-name'],
                      ['phone', 'WhatsApp number', 'We add you to your family’s WhatsApp group. Outside Nigeria, start with your country code.', 'tel', 'tel'],
                      ['email', 'Email', null, 'email', 'email'],
                    ] as const
                  ).map(([key, label, helper, type, auto]) => (
                    <div className={s.field} key={key}>
                      <label htmlFor={'join-' + key}>{label}</label>
                      {helper && <p id={'join-' + key + '-help'} className={s.helper}>{helper}</p>}
                      <input
                        id={'join-' + key}
                        type={type}
                        autoComplete={auto}
                        value={details[key]}
                        maxLength={key === 'email' ? 254 : 80}
                        aria-invalid={fieldErrors[key] ? true : undefined}
                        aria-describedby={[helper ? 'join-' + key + '-help' : '', fieldErrors[key] ? 'join-' + key + '-error' : ''].filter(Boolean).join(' ') || undefined}
                        onChange={(event) => {
                          setDetails({ ...details, [key]: event.target.value });
                          if (fieldErrors[key]) setFieldErrors({ ...fieldErrors, [key]: undefined });
                        }}
                      />
                      <FieldError id={'join-' + key + '-error'}>{fieldErrors[key]}</FieldError>
                    </div>
                  ))}
                </>
              ) : (
                <fieldset className={s.choices} id="join-focus">
                  <legend className={s.fits}>Choose what fits</legend>
                  <div className={s.optionList}>
                    {focusOptions.map((option) => (
                      <label key={option}>
                        <input
                          type="checkbox"
                          checked={focus.includes(option)}
                          onChange={(e) =>
                            setFocus(
                              e.target.checked
                                ? [...focus, option]
                                : focus.filter((x) => x !== option),
                            )
                          }
                        />
                        {option}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {error && (
                <p className={s.notice} role="alert">
                  {error}
                </p>
              )}
              {/* TURNSTILE-JOIN: where Cloudflare's tick box goes if it asks for one (empty, and off, otherwise). */}
              {step === 2 && <div className={s.robot} data-turnstile-anchor="" />}
              {step === 2 && <p className={s.feeNote}>Your first 10 days are to see if the WMT community is where you want to be. After that, there’s an administrative fee of ₦5,000 a month to keep the platform and community running.</p>}
              <button type="submit" className={s.button} disabled={busy}>
                {busy ? 'Saving…' : step === 1 ? 'Continue' : 'Save my place'}
              </button>
              {step === 2 && (
                <button
                  type="button"
                  className={s.ghost}
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setStep(1);
                  }}
                >
                  Back
                </button>
              )}
            </form>
            {event && (
              <p className={s.center}>
                <Link to={'/events/' + event.key}>
                  {`Free on ${new Date(event.starts_at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }).replace(',', '')}: ${event.title} →`}
                </Link>
              </p>
            )}
            <p className={s.center}>
              Already a member? <Link to="/signin">Sign in</Link> ·{' '}
              <Link to="/privacy">Privacy</Link>
            </p>
          </>
        )}
      </main>
      <img className={s.skyline} src="/img/website/wide-1x.webp" srcSet={imageSet('wide')} sizes="100vw" alt="" />
      <Footer />
    </div>
  );
}
