import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, HoldButton, Sheet } from '../../components/ui';
import { signOutEverywhere } from '../../lib/auth';
import { useLeavePhone } from '../offline/useLeavePhone';
import s from './You.module.css';

/** Settings > Account (SESS-01): for a lost or shared phone. Sign out on You ends this device only. */
export function SignOutEverywhere() {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const { leave, busy, sheet } = useLeavePhone(signOutEverywhere);

  function onConfirm() {
    setFailed(false);
    void leave(() => navigate('/signin', { replace: true }), () => setFailed(true));
  }

  return (
    <>
      <p className={s.help}>Lost a phone, or signed in on someone else&apos;s? End your sign-in on every device.</p>
      <div className={s.actions}>
        <Button variant="secondary" onClick={() => { setFailed(false); setAsking(true); }}>
          Sign out everywhere
        </Button>
      </div>
      {sheet}
      {asking && !sheet && (
        <Sheet title="Sign out everywhere?" closeLabel="Cancel" onClose={() => { if (!busy) setAsking(false); }}>
          <p className={s.readOnly}>This signs you out on every phone and computer, this one too. To come back, you&apos;ll sign in again.</p>
          {failed && (
            <p className={s.error} role="alert">
              We couldn&apos;t do that just now, so your devices may still be signed in. Check your connection and try again.
            </p>
          )}
          <div className={s.actions}>
            <HoldButton block disabled={busy} onConfirm={onConfirm}>
              {busy ? 'Signing out…' : 'Sign out everywhere'}
            </HoldButton>
          </div>
        </Sheet>
      )}
    </>
  );
}
