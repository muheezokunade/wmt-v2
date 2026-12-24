import { useSpace } from '../../app/space';
import { Button, ScreenSkeleton, SubHeader } from '../../components/ui';
import { FRIEND_STATUS, useAdminFriends } from '../../lib/friends';
import s from '../you/InviteFriend.module.css';
import v from './Invites.module.css';

const dayOf = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }).format(new Date(at));

/** /admin/invites (INVITE-1): who invited whom, and website sign-ups that came with a friend's code. Read-only. */
export function Component() {
  const space = useSpace();
  const isAdmin = space.role === 'owner' || space.role === 'admin';
  const list = useAdminFriends(space.id, isAdmin);
  const data = list.data;
  return (
    <>
      <SubHeader title="Invites" subline="Who brought whom" backTo="/you" />
      <div className={s.body}>
        {!isAdmin && <p className={s.muted}>Only the group’s owner and admins see this.</p>}
        {isAdmin && list.isPending && <ScreenSkeleton label="Loading invites" hero={false} rows={3} />}
        {isAdmin && list.isError && !data && (
          <>
            <p role="alert">We couldn’t load the invites. Check your connection and try again.</p>
            <Button variant="secondary" disabled={list.isFetching} onClick={() => void list.refetch()}>Try again</Button>
          </>
        )}
        {data && (
          <>
            {/* P-46: shorter headings that don't leave a word alone on a phone. */}
            <h2 className={s.h2}>Joined with an invite link</h2>
            {data.invites.length === 0 && <p className={s.muted}>None yet.</p>}
            {data.invites.length > 0 && (
              <ul className={`${s.friends} ${v.list}`}>
                {data.invites.map((i) => (
                  <li key={i.id}>
                    <span className={s.friendText}>
                      <span className={s.friendName}>{i.friend}</span>
                      <span className={s.friendLine}>Invited by {i.inviter} · joined {dayOf(i.joined_at)}</span>
                    </span>
                    <span className={`${s.status} ${v[i.status]}`}>
                      {FRIEND_STATUS[i.status]}{i.coins ? ` · +${i.coins} coins` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <h2 className={s.h2}>Website sign-ups with an invite</h2>
            {data.registrations.length === 0 && <p className={s.muted}>None yet.</p>}
            {data.registrations.length > 0 && (
              <ul className={`${s.friends} ${v.list}`}>
                {data.registrations.map((r, n) => (
                  <li key={`${r.first_name}-${r.created_at}-${n}`}>
                    <span className={s.friendText}>
                      <span className={s.friendName}>{r.first_name}</span>
                      <span className={s.friendLine}>Invited by {r.inviter} · signed up for {r.season} on {dayOf(r.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}
