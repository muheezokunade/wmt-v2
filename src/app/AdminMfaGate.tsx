import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Outlet } from 'react-router-dom';
import { Button, SubHeader } from '../components/ui';
import { assuranceLevel, startTotpSetup, verifiedTotpFactor, verifyTotp, type TotpSetup } from '../lib/auth';
import s from '../routes/admin/Admin.module.css';
import { useSpace } from './space';

type Step =
  | { kind: 'checking' }
  | { kind: 'open' }
  | { kind: 'failed' }
  | { kind: 'setup'; started: TotpSetup | null }
  | { kind: 'code'; factorId: string };

/**
 * F-10 (#263): owners and admins pass a second sign-in step before the admin pages. The database
 * already treats an owner or admin with only one step (aal1) as a member, so this screen is what
 * gets them to aal2: set up an authenticator app once, then enter its code once per session.
 * Members and moderators go straight through; each admin page still shows its own "owners and
 * admins only" text to them.
 */
export function AdminMfaGate() {
  const space = useSpace();
  const needsStep = space.role === 'owner' || space.role === 'admin';
  const [step, setStep] = useState<Step>(needsStep ? { kind: 'checking' } : { kind: 'open' });

  const check = useCallback(async () => {
    setStep({ kind: 'checking' });
    try {
      if ((await assuranceLevel()) === 'aal2') return setStep({ kind: 'open' });
      const factorId = await verifiedTotpFactor();
      setStep(factorId ? { kind: 'code', factorId } : { kind: 'setup', started: null });
    } catch {
      setStep({ kind: 'failed' });
    }
  }, []);

  useEffect(() => {
    if (needsStep) void check();
    else setStep({ kind: 'open' });
  }, [needsStep, check]);

  if (step.kind === 'open') return <Outlet />;
  if (step.kind === 'checking') return <SubHeader title="Two-step sign-in" backTo="/you" />;
  if (step.kind === 'failed') {
    return (
      <>
        <SubHeader title="Two-step sign-in" backTo="/you" />
        <div className={s.body}>
          <p className={s.empty}>Couldn't check your two-step sign-in. Check your connection and try again.</p>
          <Button onClick={() => void check()}>Try again</Button>
        </div>
      </>
    );
  }
  return <SecondStep step={step} onSetup={(started) => setStep({ kind: 'setup', started })} onPassed={() => setStep({ kind: 'open' })} />;
}

function SecondStep({ step, onSetup, onPassed }: {
  step: Extract<Step, { kind: 'setup' | 'code' }>;
  onSetup: (setup: TotpSetup) => void;
  onPassed: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setup = step.kind === 'setup' ? step.started : null;
  const factorId = step.kind === 'code' ? step.factorId : setup?.factorId ?? null;
  const title = step.kind === 'setup' ? 'Set up two-step sign-in' : 'Two-step sign-in';

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      onSetup(await startTotpSetup());
    } catch {
      setError("Couldn't start the setup. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!factorId || code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await verifyTotp(factorId, code);
      onPassed();
    } catch {
      setError("That code didn't work. Use the newest code in the app, and check that your phone's time is set automatically.");
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title={title} backTo="/you" />
      <div className={s.body}>
        {step.kind === 'setup' && !setup ? (
          <>
            <p className={s.empty}>
              Admin pages need a second step after your sign-in code: a 6-digit code from an authenticator app on your
              phone, such as Google Authenticator, Microsoft Authenticator or 1Password. You set it up once.
            </p>
            <Button onClick={() => void begin()} disabled={busy}>Set up an authenticator app</Button>
          </>
        ) : null}
        {setup ? (
          <>
            <p className={s.empty}>Scan this with your authenticator app, or type the key into it.</p>
            <img src={setup.qrCode} alt="QR code for your authenticator app" width={180} height={180} />
            <p className={s.muted}>Key: <code>{setup.secret}</code></p>
          </>
        ) : null}
        {step.kind === 'code' ? (
          <p className={s.empty}>Enter the 6-digit code from your authenticator app to open the admin pages.</p>
        ) : null}
        {factorId ? (
          <form onSubmit={(event) => void confirm(event)}>
            <label className={s.label} htmlFor="admin-mfa-code">6-digit code from the app</label>
            <div className={s.inline}>
              <input
                id="admin-mfa-code"
                className={s.input}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              <Button type="submit" disabled={busy || code.length !== 6}>Confirm</Button>
            </div>
          </form>
        ) : null}
        {error ? <p className={s.errors} role="alert">{error}</p> : null}
        <p className={s.summary}>Lost your phone? Ask the group owner or WMT support to reset your two-step sign-in.</p>
      </div>
    </>
  );
}
