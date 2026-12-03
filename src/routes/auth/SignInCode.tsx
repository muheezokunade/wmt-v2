import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Toggle } from '../../components/ui';
import { REMEMBER_DAYS, sendCode, useAuth, verifyCode } from '../../lib/auth';
import { peekNext } from '../../app/next';
import { AuthScreen } from './AuthScreen';
import {
  CODE_LENGTH,
  CODE_MINUTES,
  RESEND_SECONDS,
  clearPendingEmail,
  maskEmail,
  pendingEmail,
  savePendingEmail,
  signInMessage,
} from './signInMessages';
import s from './AuthScreen.module.css';

function secondsLeft(sentAt: number, now: number): number {
  return Math.max(0, Math.ceil((sentAt + RESEND_SECONDS * 1000 - now) / 1000));
}

/** The code's digits from whatever was typed or pasted. */
const codeFrom = (text: string) => text.replace(/\D/g, '').slice(0, CODE_LENGTH);

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Sign in, step 2: the 6-digit code (07 C20; canvas SignInCode). */
export function Component() {
  const auth = useAuth();
  const navigate = useNavigate();
  const pending = useRef(pendingEmail());
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(pending.current?.sentAt ?? 0);
  const [now, setNow] = useState(() => Date.now());
  const submitted = useRef('');

  const wait = secondsLeft(sentAt, now);
  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [wait]);

  const email = pending.current?.email;

  async function submit(value: string) {
    if (!email || value.length !== CODE_LENGTH || busy || submitted.current === value) return;
    submitted.current = value;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await verifyCode(email, value, remember);
      clearPendingEmail();
      navigate(peekNext(), { replace: true });
    } catch (err) {
      setError(signInMessage(err));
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
      savePendingEmail(email, at);
      setSentAt(at);
      setNow(at);
      setCode('');
      submitted.current = '';
      setNotice('A new code is on its way.');
    } catch (err) {
      setError(signInMessage(err));
    }
  }

  if (auth.status === 'signed-in' && !busy) return <Navigate to={peekNext()} replace />;
  if (!email) return <Navigate to="/signin" replace />;

  function onChange(value: string) {
    const digits = codeFrom(value);
    setCode(digits);
    if (digits.length === CODE_LENGTH) void submit(digits);
  }

  // iPhone: pasted text often has spaces or words ("Your code is 123 456"); keep just the digits.
  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData('text/plain') || event.clipboardData.getData('text');
    if (!text) return;
    event.preventDefault();
    onChange(text);
  }

  async function pasteCode() {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (codeFrom(text).length === CODE_LENGTH) onChange(text);
      else setError(`There's no ${CODE_LENGTH}-digit code on your clipboard. Copy it from the email and try again.`);
    } catch {
      setError('Your phone didn\'t let us read the clipboard. Tap the boxes and paste the code there.');
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submitted.current = '';
    void submit(code);
  }

  const activeBox = Math.min(code.length, CODE_LENGTH - 1);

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
            <button type="button" onClick={resend}>
              Send it again
            </button>
          </>
        )
      }
    >
      <form onSubmit={onSubmit}>
        <div className={s.code}>
          <input
            className={s.codeInput}
            aria-label={`${CODE_LENGTH}-digit code`}
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]*"
            autoFocus
            value={code}
            onChange={(event) => onChange(event.target.value)}
            onPaste={onPaste}
          />
          <div className={s.boxes} aria-hidden="true">
            {Array.from({ length: CODE_LENGTH }, (_, i) => (
              <span key={i} className={[s.box, i === activeBox ? s.boxActive : ''].filter(Boolean).join(' ')}>
                {code[i] ?? ''}
              </span>
            ))}
          </div>
        </div>
        {typeof navigator.clipboard?.readText === 'function' && (
          <button type="button" className={s.paste} onClick={() => void pasteCode()} disabled={busy}>
            Paste code
          </button>
        )}
        <div className={s.remember}>
          <Toggle title={`Remember this phone for ${REMEMBER_DAYS} days`} checked={remember} onChange={setRemember} />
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
        <div className={s.actions}>
          <button type="submit" className={s.button} disabled={busy || code.length !== CODE_LENGTH}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </AuthScreen>
  );
}
