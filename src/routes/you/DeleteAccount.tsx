import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonLink, HoldButton, SubHeader } from '../../components/ui';
import { signOut, signOutEverywhere } from '../../lib/auth';
import { downloadFailure, downloadMyData } from '../../lib/downloadMyData';
import { requestAccountDeletion } from '../../lib/you';
import s from './You.module.css';

/**
 * Delete my account (/you/delete; 07 C18). Wording from the 03 Copy Deck (You). UX audit M-49: what happens to the
 * membership, the card and money already paid (true at once: request_account_deletion stops the payments itself), the
 * download on this page, and a way out.
 */
export function Component() {
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [progress, setProgress] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function onDownload() {
    setError(null);
    setSaved(null);
    try {
      setSaved(await downloadMyData(setProgress));
    } catch (err) {
      setError(downloadFailure(err));
    } finally {
      setProgress(null);
    }
  }

  async function onDelete() {
    setBusy(true);
    setError(null);
    try {
      await requestAccountDeletion();
      // The account is going, so every sign-in ends now. If that can't be done, this one still does.
      await signOutEverywhere().catch(signOut);
      navigate('/signin', { replace: true });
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
          This permanently deletes your goals, history, coins and posts, and any sign-ups for 2027 or an event made with your
          account&apos;s email address. It can&apos;t be undone.
        </p>
        <p className={s.notice}>
          If you have a membership, it ends as soon as you confirm. Your saved card is switched off and won&apos;t be charged
          again. What you&apos;ve already paid isn&apos;t refunded.
        </p>
        <div className={s.actions}>
          <Button variant="secondary" disabled={busy || progress !== null} onClick={() => void onDownload()}>
            {progress ? 'Preparing…' : 'Download my data first'}
          </Button>
        </div>
        {(progress || saved) && <p className={s.notice} role="status">{progress ?? saved}</p>}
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
          <ButtonLink variant="secondary" to="/you/settings">Keep my account</ButtonLink>
        </div>
      </div>
    </>
  );
}
