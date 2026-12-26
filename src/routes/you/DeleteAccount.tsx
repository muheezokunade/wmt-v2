import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonLink, HoldButton, SubHeader } from '../../components/ui';
import { SpaceContext } from '../../app/space';
import { signOut, signOutEverywhere, useAuth } from '../../lib/auth';
import { useMyCertificates } from '../../lib/certificates';
import { downloadFailure, downloadMyData } from '../../lib/downloadMyData';
import { useMyHistory } from '../../lib/history';
import { useMyDay } from '../../lib/today';
import { useMySpaces } from '../../lib/spaces';
import { requestAccountDeletion } from '../../lib/you';
import { NO_CONNECTION, wentWrong } from '../../lib/wentWrong';
import d from './DeleteAccount.module.css';
import s from './You.module.css';
import { useLeavePhone } from '../offline/useLeavePhone';

// The account is going, so every sign-in ends now. If that can't be done, this one still does.
const endAll = () => signOutEverywhere().catch(signOut);

/**
 * Delete my account (/you/delete; 07 C18). Wording from the 03 Copy Deck (You). UX audit M-49: what happens to the
 * membership, the card and money already paid (true at once: request_account_deletion stops the payments itself), the
 * download on this page, and a way out.
 */
export function Component() {
  const navigate = useNavigate();
  // OFFLINE-5: work not yet sent is asked about first; the phone's own copy goes with the account.
  const { leaveNow } = useLeavePhone(endAll);
  // DEACTIVATE: someone away from every group can still delete, and has no group here. Then nothing is counted.
  const space = useContext(SpaceContext);
  const userId = useAuth().user?.id ?? null;
  // What goes, counted. Deleting takes every group with it and these reads are for one, so more than one gets words only;
  // so does a count that can't be read, and a zero.
  const one = useMySpaces(userId).data?.length === 1;
  const history = useMyHistory(space?.id ?? 'none', space ? userId : null);
  const day = useMyDay(space?.id ?? 'none', space ? userId : null);
  const certificates = useMyCertificates(userId);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = typed.trim() === 'DELETE';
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
      await leaveNow(() => navigate('/signin', { replace: true }));
    } catch (err) {
      const why = wentWrong(err);
      setError(why === NO_CONNECTION ? why : 'Something went wrong on our side. Nothing was deleted. Please try again.');
      setBusy(false);
    }
  }

  const days = one ? history.data?.days.length : 0;
  const coins = one ? day.data?.stats.coins : 0;
  const medals = one ? certificates.data?.filter((c) => !c.revoked_at).length : 0;
  const goes = [
    { title: 'Your goals and history', line: days ? `${days.toLocaleString('en-GB')} ${days === 1 ? 'day' : 'days'} of ticks, reviews and plans` : 'Every tick, review and plan' },
    {
      title: 'Your coins and medals',
      line: coins && medals
        ? `${coins.toLocaleString('en-GB')} ${coins === 1 ? 'coin' : 'coins'}, ${medals} ${medals === 1 ? 'medal and its certificate' : 'medals and their certificates'}`
        : 'Your balance, medals and their certificates',
    },
    { title: 'Your posts and comments', line: 'Everything you shared in Community' },
    { title: 'Your sign-ups', line: "For 2027 or an event, made with your account's email address" },
  ];

  return (
    <>
      <SubHeader title="Delete my account" backTo="/you/settings" />
      <div className={s.body}>
        <p className={d.lead}>This deletes everything below for good. <b>It can&apos;t be undone.</b></p>
        <ul className={d.card} aria-label="What is deleted">
          {goes.map((g) => (
            <li key={g.title}>
              <Bin />
              <span>
                <span className={d.title}>{g.title}</span>
                <span className={d.line}>{g.line}</span>
              </span>
            </li>
          ))}
        </ul>

        {/* True at once: private.stop_payments_for_deletion. The records: private.delete_account and Privacy (DEC-32). */}
        <section className={d.part} aria-labelledby="delete-membership">
          <h2 id="delete-membership">Your membership</h2>
          <p>
            If you have one, it ends as soon as you confirm. Your saved card is switched off and won&apos;t be charged again. What
            you&apos;ve already paid isn&apos;t refunded.
          </p>
          <p>We keep payment records for 6 years, without your name, email or card details.</p>
        </section>

        <section className={d.part} aria-labelledby="delete-copy">
          <h2 id="delete-copy">Want a copy first?</h2>
          <Button variant="secondary" block disabled={busy || progress !== null} onClick={() => void onDownload()}>
            {progress ? 'Preparing…' : 'Download my data'}
          </Button>
          {(progress || saved) && <p className={d.status} role="status">{progress ?? saved}</p>}
        </section>

        <section className={d.part} aria-labelledby="delete-confirm">
          <h2 id="delete-confirm">Confirm</h2>
          <div className={d.card}>
            <label className={d.confirm} htmlFor="confirm-delete">Type DELETE to confirm</label>
            <input
              id="confirm-delete"
              className={s.input}
              autoComplete="off"
              autoCapitalize="characters"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        </section>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {!ready && <p className={d.wakes}>The button wakes up when you type DELETE.</p>}
        <div className={s.actions}>
          <HoldButton className={ready ? s.danger : d.asleep} disabled={busy || !ready} onConfirm={() => void onDelete()}>
            {busy ? 'Deleting…' : 'Delete my account'}
          </HoldButton>
          <ButtonLink variant="secondary" to="/you/settings">Keep my account</ButtonLink>
        </div>
      </div>
    </>
  );
}

function Bin() {
  return (
    <svg className={d.bin} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
    </svg>
  );
}
