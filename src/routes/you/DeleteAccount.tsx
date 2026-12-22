import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HoldButton, SubHeader } from '../../components/ui';
import { signOut, signOutEverywhere } from '../../lib/auth';
import { requestAccountDeletion } from '../../lib/you';
import { useLeavePhone } from '../offline/useLeavePhone';
import s from './You.module.css';

// The account is going, so every sign-in ends now. If that can't be done, this one still does.
const endAll = () => signOutEverywhere().catch(signOut);

/** Delete my account (/you/delete; 07 C18). Wording from the 03 Copy Deck (You). */
export function Component() {
  const navigate = useNavigate();
  const { leaveNow } = useLeavePhone(endAll);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    setBusy(true);
    setError(null);
    try {
      await requestAccountDeletion();
      await leaveNow(() => navigate('/signin', { replace: true }));
    } catch {
      setError('Something went wrong on our side. Nothing was deleted. Please try again.');
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title="Delete my account" backTo="/you/settings" />
      <div className={s.body}>
        <p className={s.notice}>
          This permanently deletes your goals, history, coins and posts. It can't be undone. If you want a copy, download your data first.
        </p>
        <label className={s.label} htmlFor="confirm-delete">
          Type DELETE to confirm
        </label>
        <input
          id="confirm-delete"
          className={s.input}
          autoComplete="off"
          autoCapitalize="characters"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          <HoldButton className={s.danger} disabled={busy || typed.trim() !== 'DELETE'} onConfirm={() => void onDelete()}>
            {busy ? 'Deleting…' : 'Delete my account'}
          </HoldButton>
        </div>
      </div>
    </>
  );
}
