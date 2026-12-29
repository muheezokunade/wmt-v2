import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Toggle } from '../../components/ui';
import { SignInError, sendCode, signInWithGoogle, useAuth, verifyCode } from '../../lib/auth';
import { reportError } from '../../lib/monitoring';
import { nextInvite, peekNext } from '../../app/next';
import { GoogleG } from '../../components/GoogleG';
import { OpenOutside } from '../../components/OpenOutside';
import { readJoinIntent } from '../../lib/joinDirect';
import { inAppBrowser, signInAddress } from '../../lib/inAppBrowser';
import { AuthScreen } from './AuthScreen';
import {
  CODE_LATE,
  CODE_LENGTH,
  GOOGLE_INSTEAD,
  LATE_SECONDS,
  OLD_CODE_LENGTH,
  CODE_MINUTES,
  EMAIL_REFUSED,
  NEWEST_CODE_ONLY,
  NEW_CODE_SENT,
  clearPendingEmail,
  emailResting,
  holdResendUntil,
  maskEmail,
  pendingEmail,
  restEmail,
  savePendingEmail,
  sendCodeMessage,
  signInMessage,
} from './signInMessages';
import { useWarmJoin } from './warmJoin';
import s from './AuthScreen.module.css';

function secondsLeft(resendAt: number, now: number): number {
  return Math.max(0, Math.ceil((resendAt - now) / 1000));
}

/** The code's digits from whatever was typed or pasted. */
const codeFrom = (text: string) => text.replace(/\D/g, '').slice(0, CODE_LENGTH);
const fullCode = (digits: string) => digits.length === CODE_LENGTH || digits.length === OLD_CODE_LENGTH;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Sign in, step 2: the 8-digit code (07 C20, A-07; canvas SignInCode). */
export function Component() {
  const auth = useAuth();
  const navigate = useNavigate();
  const pending = useRef(pendingEmail());
  const [code, setCode] = useState('');
  const [stay, setStay] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() => (emailResting(pending.current?.email ?? '') ? EMAIL_REFUSED : null));
  // GOOGLE-FIRST (Muheez, 29 Dec): once anything goes wrong, or the code is a minute late, Google is offered right here.
  const [google, setGoogle] = useState(() => emailResting(pending.current?.email ?? ''));
  const [resting, setResting] = useState(google);
  const [late, setLate] = useState(false);
  const [inApp] = useState(inAppBrowser);
  const [notice, setNotice] = useState<string | null>(null);
  // The code may still be good: her line or our side failed, not the code. "Try again" sends the same one; no new email.
  const [again, setAgain] = useState(false);
  const [resendAt, setResendAt] = useState(pending.current?.resendAt ?? 0);
  const [now, setNow] = useState(() => Date.now());
  const submitted = useRef('');
  const input = useRef<HTMLInputElement>(null);

  useWarmJoin();

  const wait = secondsLeft(resendAt, now);
  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [wait]);

  const email = pending.current?.email;

  // From the first code, so asking for another one doesn't take the message away. A phone stops timers while she looks
  // in her mail, and this one goes off as she comes back.
  useEffect(() => {
    const sentAt = pending.current?.sentAt;
    if (sentAt === undefined) return undefined;
    const timer = window.setTimeout(() => setLate(true), Math.max(0, sentAt + LATE_SECONDS * 1000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, []);

  async function submit(value: string) {
    if (!email || !fullCode(value) || busy || submitted.current === value) return;
    submitted.current = value;
    setBusy(true);
    setAgain(false);
    setError(null);
    setNotice(null);
    try {
      await verifyCode(email, value, stay);
      clearPendingEmail();
      navigate(peekNext(), { replace: true });
    } catch (err) {
      const badCode = err instanceof SignInError && err.kind === 'bad-code';
      setError(badCode && (pending.current?.sends ?? 1) > 1 ? NEWEST_CODE_ONLY : signInMessage(err));
      setAgain(!badCode);
      setGoogle(true);
      setBusy(false);
    }
  }

  async function resend() {
    if (!email || wait > 0) return;
    setError(null);
    setNotice(null);
    try {
      await sendCode(email);
      const at = Date.now();
      pending.current = savePendingEmail(email, at);
      setResendAt(pending.current.resendAt);
      setNow(at);
      setCode('');
      setAgain(false);
      submitted.current = '';
      setNotice(NEW_CODE_SENT);
    } catch (err) {
      setError(sendCodeMessage(err));
      setGoogle(true);
      if (err instanceof SignInError && err.kind === 'email-refused') {
        reportError(new Error('Sign-in codes: the mail service refused an email'));
        restEmail(email);
        setResting(true);
      }
      // F-06: Supabase says exactly how long this address must wait; hold the button that long.
      if (err instanceof SignInError && err.kind === 'wait' && err.retryAfter) {
        const at = Date.now();
        const until = at + err.retryAfter * 1000;
        holdResendUntil(until);
        setResendAt(until);
        setNow(at);
      }
    }
  }

  if (auth.status === 'signed-in' && !busy) return <Navigate to={peekNext()} replace />;
  if (!email) return <Navigate to="/signin" replace />;

  // Signs in by itself at 8 digits. A-07 changeover: a 6-digit code signs in only when it arrives
  // whole (pasted or autofilled into an empty field), so typing an 8-digit code never stops at 6.
  function onChange(value: string, pasted = false) {
    const digits = codeFrom(value);
    const whole = digits.length === OLD_CODE_LENGTH && (pasted || code.length === 0);
    setCode(digits);
    setAgain(false);
    if (digits.length === CODE_LENGTH || whole) void submit(digits);
  }

  // iPhone: pasted text often has spaces or words ("Your code is 123 456"); keep just the digits.
  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData('text/plain') || event.clipboardData.getData('text');
    if (!text) return;
    event.preventDefault();
    onChange(text, true);
  }

  async function pasteCode() {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (fullCode(codeFrom(text))) onChange(text, true);
      else setError(`There's no ${CODE_LENGTH}-digit code on your clipboard. Copy it from the email and try again.`);
    } catch {
      // iPhone: Safari asks with its own small Paste bubble; if that's missed, paste into the field instead.
      input.current?.focus();
      setError('Press and hold the box above, then tap Paste. Or type the code.');
    }
  }

  async function withGoogle() {
    setError(null);
    try {
      await signInWithGoogle(email);
    } catch (err) {
      setError(signInMessage(err));
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submitted.current = '';
    void submit(code);
  }

  return (
    <AuthScreen
      documentTitle="Check your email"
      title="Check your email"
      compactTitle
      lead={`We sent a code to ${maskEmail(email)}. It works for ${CODE_MINUTES} minutes.`}
      footer={
        wait > 0 ? (
          <>
            No code?{' '}
            <button type="button" disabled>
              Send it again
            </button>{' '}
            in {clock(wait)}
          </>
        ) : (
          <>
            No code?{' '}
            <button type="button" onClick={resend} disabled={resting}>
              Send it again
            </button>
          </>
        )
      }
    >
      {/* SIGN-IN: a mistyped address had no way back but the browser's. The field there still has it, to correct. */}
      <Link className={s.otherEmail} to="/signin">
        Use a different email
      </Link>
      <form onSubmit={onSubmit}>
        {/* One plain, visible field (not boxes over a hidden input): iPhone only offers Paste on a
            field it can see, so press and hold → Paste works like anywhere else. */}
        <div className={s.code}>
          <input
            ref={input}
            className={s.codeInput}
            aria-label={`${CODE_LENGTH}-digit code`}
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder={'·'.repeat(CODE_LENGTH)}
            autoFocus
            value={code}
            onChange={(event) => onChange(event.target.value)}
            onPaste={onPaste}
          />
        </div>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className={s.lead} role="status">
            {notice}
          </p>
        )}
        {(google || late) && !busy && (
          <div className={s.instead}>
            {!error && !notice && <p className={s.insteadLead} role="status">{CODE_LATE}</p>}
            {inApp ? (
              <OpenOutside browser={inApp} address={signInAddress(nextInvite(), Boolean(readJoinIntent()))} button={s.button} plainButton={`${s.button} ${s.glassButton}`} />
            ) : (
              <>
                <p className={s.insteadText}>{GOOGLE_INSTEAD}</p>
                <button type="button" className={`${s.button} ${s.google}`} onClick={() => void withGoogle()}>
                  <GoogleG />
                  Continue with Google
                </button>
              </>
            )}
          </div>
        )}
        {typeof navigator.clipboard?.readText === 'function' && (
          <button type="button" className={s.paste} onClick={() => void pasteCode()} disabled={busy}>
            Paste code
          </button>
        )}
        <div className={s.remember}>
          <Toggle title="Stay signed in on this phone" checked={stay} onChange={setStay} />
        </div>
        {again && (
          <div className={s.actions}>
            <button type="submit" className={s.button}>Try again</button>
          </div>
        )}
        {/* UI audit finding 41: the code signs in by itself at 8 digits, so the button is there for
            screen readers and keyboards only; a line says it's working. */}
        {busy && (
          <p className={s.lead} role="status">
            Signing in…
          </p>
        )}
        {!again && (
          <button type="submit" className={s.srOnly} disabled={busy || !fullCode(code)}>
            Sign in
          </button>
        )}
      </form>
    </AuthScreen>
  );
}
