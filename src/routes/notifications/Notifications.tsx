import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { EmptyState, ScreenSkeleton, SubHeader, LoadError } from '../../components/ui';
import { notLoaded, useOnceReady } from '../../lib/loaded';
import { useAuth } from '../../lib/auth';
import { badgeFor, groupInbox, inboxKey, markRead, unreadKey, useInbox, type Badge, type InboxItem, type InboxRow } from '../../lib/inbox';
import { useMyMissItems } from '../../lib/missed';
import { retrySlowReads } from '../../lib/slowReads';
import { useSpace } from '../../app/space';
import { useProfile } from '../../lib/you';
import { OwedNow } from './OwedNow';
import s from './Notifications.module.css';
import { formatTimeIn } from '../../lib/time';

/**
 * Notifications (G-20; 07 C13; canvas Notifications): Today, Yesterday as one daily digest row,
 * Earlier. Each row: a circle, one line, the time and an unread dot; the same reminder on the
 * same day collapses into one row. Opening a row marks it read and goes where it points.
 * B-02: what a missed day still asks for comes first, until it's done.
 */

const PATHS: Record<Badge, string> = {
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M17 11.5a2.5 2.5 0 1 0 0-5M16 14.6c2.8-.3 5 1.3 5.5 4.4',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0',
  medal: 'M8 3h8l-2.5 6h-3zM12 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM12 13v4',
  reply: 'M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5z',
};
function Icon({ badge }: { badge: Badge }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[badge]} />
    </svg>
  );
}

const time = (iso: string) => formatTimeIn(new Date(iso));

/**
 * N-22: "reflection" is only the nightly one in Close your day. The missed-day reminder was stored as "Your reflection
 * is due"; it's shown as the voice note it is. (The words the server writes are unchanged here.)
 */
export const rowTitle = (row: Pick<InboxRow, 'title' | 'url'>) =>
  row.url.startsWith('/today/item/') && row.title === 'Your reflection is due' ? 'Your missed-day voice note is due' : row.title;

const Chevron = () => (
  <svg className={s.chevron} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
);
const weekday = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(new Date(iso));
const weekdayLong = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(iso));

export function Component() {
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const inbox = useInbox();
  const spaceId = useSpace().id;
  const owed = useMyMissItems(spaceId, userId);
  // B-02: the list waits for the first answer, so a card doesn't push a row down under her thumb. One failed try ends the wait.
  // Trying again later doesn't start it over: the list, and the card with its button, stay while it asks.
  const checking = !useOnceReady(!(owed.isLoading && owed.failureCount === 0));
  const uncheckable = useOnceReady(owed.isError) && owed.data === undefined;
  const [digestOpen, setDigestOpen] = useState(false);
  const [notMarked, setNotMarked] = useState(false);
  // G-20 (audit, 6 Dec): Today and Yesterday in the member's own time zone, not the device's.
  const timeZone = useProfile(userId).data?.time_zone;
  const groups = groupInbox(checking ? [] : (inbox.data ?? []), Date.now(), timeZone);
  const anyUnread = (inbox.data ?? []).some((i) => !i.read_at);

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: inboxKey(userId) }),
      queryClient.invalidateQueries({ queryKey: unreadKey(userId) }),
    ]);
  }

  function open(row: InboxRow) {
    if (row.unread) void markRead(row.ids).then(refresh).catch(() => undefined);
    navigate(row.url);
  }

  async function markAll() {
    setNotMarked(false);
    // Read at once, so a slow line doesn't leave the tap unanswered; put back if it can't be saved.
    await Promise.all([inboxKey(userId), unreadKey(userId)].map((queryKey) => queryClient.cancelQueries({ queryKey })));
    const before = queryClient.getQueryData<InboxItem[]>(inboxKey(userId));
    const unread = queryClient.getQueryData<number>(unreadKey(userId));
    const now = new Date().toISOString();
    queryClient.setQueryData<InboxItem[]>(inboxKey(userId), (all) => all?.map((i) => ({ ...i, read_at: i.read_at ?? now })));
    queryClient.setQueryData(unreadKey(userId), 0);
    // The button goes with the last unread row: the focus moves to the heading, as it does on a new screen (RouteFocus).
    const heading = document.querySelector<HTMLElement>('main h1, h1');
    if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
    try {
      await markRead();
    } catch {
      queryClient.setQueryData(inboxKey(userId), before);
      queryClient.setQueryData(unreadKey(userId), unread);
      setNotMarked(true);
    } finally {
      await refresh();
    }
  }

  const list = (rows: InboxRow[], when: (iso: string) => string) =>
    rows.map((row) => (
      <li key={row.key}>
        <button type="button" className={s.row} onClick={() => open(row)}>
          <span className={s.circle} aria-hidden="true">
            {row.count > 1 ? row.count : <Icon badge={badgeFor(row.kind, row.title, row.topic)} />}
          </span>
          {/* N-22: the title, one grey line saying more, and a chevron; P-10: unread titles in semibold. */}
          <span className={s.text}>
            <span className={row.unread ? s.unreadTitle : undefined}>
              {rowTitle(row)}
              {row.count > 1 ? ` · ${row.count} times` : ''}
            </span>
            {row.body && row.body !== row.title && <span className={s.sub}>{row.body}</span>}
          </span>
          <span className={s.time}>{when(row.at)}</span>
          <span className={row.unread ? s.dot : s.noDot} aria-label={row.unread ? 'Unread' : undefined} />
          <Chevron />
        </button>
      </li>
    ));

  // Nothing to show yet: say so, and keep the note at the foot from being pushed down when the list comes.
  const loading = !notLoaded(inbox) && (checking || !inbox.data);
  const empty = !checking && !uncheckable && !owed.data?.length && inbox.data?.length === 0;

  return (
    <>
      <SubHeader title="Notifications" backTo="/today" action={anyUnread && !loading ? { label: 'Mark all read', onClick: () => void markAll() } : undefined} />
      <div className={s.body}>
        {notLoaded(inbox) && <LoadError what="your notifications" reads={[inbox]} />}
        {notMarked && <p className={s.failed} role="alert">Couldn&apos;t mark them read. Check your connection and try again.</p>}
        {empty && <EmptyState art="bell">Nothing yet. Your reminders and family news will show here.</EmptyState>}

        {userId && (
          <OwedNow spaceId={spaceId} userId={userId} timeZone={timeZone ?? 'Africa/Lagos'} items={owed.data ?? []} failed={uncheckable} onRetry={() => void retrySlowReads(queryClient).then(() => owed.refetch())} />
        )}

        {loading && <ScreenSkeleton label="Loading your notifications" hero={false} />}

        {groups.today.length > 0 && (
          <section aria-label="Today">
            <h2 className={s.group}>Today</h2>
            <ul className={s.list}>{list(groups.today, time)}</ul>
          </section>
        )}

        {groups.yesterday.length > 0 && (
          <section aria-label="Yesterday">
            <h2 className={s.group}>Yesterday</h2>
            <ul className={s.list}>
              <li>
                <button type="button" className={s.row} aria-expanded={digestOpen} onClick={() => setDigestOpen((o) => !o)}>
                  <span className={s.circle} aria-hidden="true">
                    {groups.yesterday.length}
                  </span>
                  <span className={s.text}>
                    <span className={groups.yesterday.some((r) => r.unread) ? s.unreadTitle : undefined}>Daily digest</span>
                    <span className={s.sub}>
                      {groups.yesterday.length} {groups.yesterday.length === 1 ? 'update' : 'updates'} from {weekdayLong(groups.yesterday[0]!.at)}
                    </span>
                  </span>
                  {/* P-10: the digest has a time like every other row: its newest update's. */}
                  <span className={s.time}>{time(groups.yesterday[0]!.at)}</span>
                  <span className={groups.yesterday.some((r) => r.unread) ? s.dot : s.noDot} />
                  <Chevron />
                </button>
              </li>
              {digestOpen && list(groups.yesterday, time)}
            </ul>
          </section>
        )}

        {groups.earlier.length > 0 && (
          <section aria-label="Earlier">
            <h2 className={s.group}>Earlier</h2>
            <ul className={s.list}>{list(groups.earlier, weekday)}</ul>
          </section>
        )}

        {/* N-11: a member can't change the hours, and a group's owner can, so no times here; N-22: say why a deadline can show at night. */}
        {!loading && <p className={s.note}>
          At night, most notifications wait until morning. Urgent ones, like deadlines, still come.
        </p>}
      </div>
    </>
  );
}
