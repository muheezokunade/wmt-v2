import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { Button, Hero, ScreenSkeleton, SubHeader, TextButton, Failure } from '../../components/ui';
import { buttonClass } from '../../components/ui/buttonClass';
import { useAuth } from '../../lib/auth';
import { FRIEND_STATUS, friendLink, makeFriendCode, myFriendsKey, useMyFriends } from '../../lib/friends';
import { joinWhen, useJoinOpen } from '../../lib/joinOpen';
import s from './InviteFriend.module.css';

const dayOf = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }).format(new Date(at));

/**
 * /you/invite (INVITE-1): her link, how the reward works, and the friends who joined with it (first names and status).
 * Her code is made the first time she opens this page. The coins come from the database when a friend's first
 * membership payment succeeds; nothing here can award them.
 */
export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const friends = useMyFriends(space.id, userId);
  const data = friends.data;
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // JOIN-SWITCH: until sign-ups open her link would land on a closed page, so there's none to send yet.
  const join = useJoinOpen();
  const open = join.open || (join.known && !join.closed);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  // Her code, on first visit.
  useEffect(() => {
    if (!open || !data?.on || data.code || !userId) return;
    let live = true;
    makeFriendCode(space.id)
      .then((code) => { if (live) queryClient.setQueryData(myFriendsKey(space.id, userId), { ...data, code }); })
      .catch(() => { if (live) setError('We couldn’t make your link. Check your connection and try again.'); });
    return () => { live = false; };
  }, [open, data, space.id, userId, queryClient]);

  const link = data?.code ? friendLink(data.code) : null;
  async function copy() {
    if (!link) return;
    setError(null);
    try { await navigator.clipboard.writeText(link); setSaid('Copied. Send it to a friend.'); }
    catch { setSaid(null); setError('We couldn’t copy it. Press and hold the link to copy it yourself.'); }
  }
  async function share() {
    if (!link) return;
    try { await navigator.share({ title: 'We Move Tomorrow', text: 'Join me on We Move Tomorrow.', url: link }); }
    catch { /* She closed the share sheet. */ }
  }

  return (
    <>
      <SubHeader title="Invite a friend" subline="Bring someone along" backTo="/you" />
      {friends.isPending && <div className={s.body}><ScreenSkeleton label="Loading your invites" rows={3} /></div>}
      {friends.isError && !data && (
        <div className={s.body}>
          <p role="alert">We couldn’t load your invites. Check your connection and try again.</p>
          <Button variant="secondary" disabled={friends.isFetching} onClick={() => void friends.refetch()}>Try again</Button>
        </div>
      )}
      {data && !data.on && (
        <div className={s.body}><p className={s.muted}>Invites aren’t open in this group yet.</p></div>
      )}
      {data?.on && (
        <>
          <Hero sky tint="rewards" label="FOR EACH FRIEND" value={data.reward} unit=" coins"
            line="When a friend you invite makes their first payment." />
          <div className={s.body}>
            <h2 className={s.h2}>Your link</h2>
            {join.closed && <p className={s.muted}>Sign-ups open {joinWhen()}. Your link will be here then.</p>}
            {open && <div className={s.actions}>
              {link
                ? <a className={buttonClass('primary', true)} href={`https://wa.me/?text=${encodeURIComponent(`Join me on We Move Tomorrow: ${link}`)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
                : <Button block disabled>Share on WhatsApp</Button>}
              <Button block variant="secondary" disabled={!link} onClick={() => void copy()}>Copy link</Button>
            </div>}
            {open && canShare && link && <TextButton onClick={() => void share()}>Share another way</TextButton>}
            {open && (link ? <p className={s.link} data-testid="friend-link">{link}</p> : !error && <p className={s.muted}>Making your link…</p>)}
            {said && <p className={s.notice} role="status">{said}</p>}
            {error && <Failure className={s.error}>{error}</Failure>}
            <ul className={s.rules}>
              <li>Your friend opens your link and joins.</li>
              <li>You get {data.reward} coins once, after their first payment.</li>
              <li>If that payment is refunded in full, the coins go back.</li>
            </ul>
            <h2 className={s.h2}>Invited friends</h2>
            {data.friends.length === 0 && <p className={s.muted}>No one yet. Friends who join with your link show here.</p>}
            {data.friends.length > 0 && (
              <ul className={s.friends}>
                {data.friends.map((f, i) => (
                  <li key={`${f.first_name}-${f.joined_at}-${i}`}>
                    <span className={s.friendText}>
                      <span className={s.friendName}>{f.first_name}</span>
                      <span className={s.friendLine}>Joined {dayOf(f.joined_at)}</span>
                    </span>
                    <span className={`${s.status} ${f.status === 'paid' ? s.paid : ''}`}>
                      {f.status === 'paid' ? `${FRIEND_STATUS.paid} +${data.reward}` : FRIEND_STATUS[f.status]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </>
  );
}
