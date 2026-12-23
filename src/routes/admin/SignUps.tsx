import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { Button, ScreenSkeleton, Sheet, SubHeader } from '../../components/ui';
import { runsWmt } from '../../lib/platform';
import { joinWhen } from '../../lib/joinOpen';
import { fetchSignUpsOpen, setSignUpsOpen, signUpsKey, signUpsMessage } from '../../lib/signUps';
import s from './Admin.module.css';

/** /admin/sign-ups (JOIN-SWITCH): WMT's owner opens and closes sign-ups for the season. It takes effect at once. */
export function Component() {
  const mine = runsWmt(useSpace());
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: signUpsKey, enabled: mine, queryFn: fetchSignUpsOpen, staleTime: 0 });
  return (
    <>
      <SubHeader title="Sign-ups" subline="WMT 2027" backTo="/you" />
      <div className={s.body}>
        {!mine && <p className={s.empty}>Only WMT’s owner can open or close sign-ups.</p>}
        {mine && state.isPending && <ScreenSkeleton label="Loading sign-ups" hero={false} rows={2} />}
        {mine && state.isError && state.data === undefined && (
          <div role="alert"><p className={s.empty}>We couldn’t check whether sign-ups are open. Check your connection and try again.</p><Button onClick={() => void state.refetch()}>Try again</Button></div>
        )}
        {mine && state.data !== undefined && (
          <SignUps open={state.data} change={async (open) => { queryClient.setQueryData(signUpsKey, await setSignUpsOpen(open)); }} />
        )}
      </div>
    </>
  );
}

export function SignUps({ open, change }: { open: boolean; change: (open: boolean) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  async function go() {
    setBusy(true); setError('');
    try {
      await change(!open);
      setSaid(open ? 'Closed. New sign-ups are refused from now.' : 'Open. Anyone can sign up from now.');
      setAsking(false);
    } catch (err) { setError(signUpsMessage(err)); }
    setBusy(false);
  }
  return (
    <>
      <h2 className={s.detailTitle} style={{ marginTop: 24 }}>{open ? 'Sign-ups are open' : 'Sign-ups are closed'}</h2>
      <p className={s.detailLine}>
        {open ? 'Anyone can sign up on the Join page, and friends’ invite links work.'
          : `The Join page says sign-ups open ${joinWhen()} and points people to the current site.`}
      </p>
      <p className={s.summary} role="status">{said}</p>
      <Button block variant={open ? 'secondary' : 'primary'} onClick={() => { setError(''); setAsking(true); }}>{open ? 'Close sign-ups' : 'Open sign-ups'}</Button>
      {asking && (
        <Sheet title={open ? 'Close sign-ups?' : 'Open sign-ups?'} closeLabel="Not now" onClose={() => { if (!busy) setAsking(false); }}>
          <p>{open ? 'The Join page stops taking new sign-ups straight away. Places already saved are kept.'
            : 'The Join page starts taking sign-ups straight away, for everyone.'}</p>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <Button block disabled={busy} onClick={() => void go()}>{busy ? 'Working…' : open ? 'Close sign-ups' : 'Open sign-ups'}</Button>
        </Sheet>
      )}
    </>
  );
}
