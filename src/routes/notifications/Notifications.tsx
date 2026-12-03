import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { initials } from '../../lib/families';
import { groupInbox, inboxKey, markRead, unreadKey, useInbox, type InboxRow } from '../../lib/inbox';
import s from './Notifications.module.css';

/**
 * Notifications (G-20; 07 C13; canvas Notifications): Today, Yesterday as one daily digest row,
 * Earlier. Each row: a circle, one line, the time and an unread dot; the same reminder on the
 * same day collapses into one row. Opening a row marks it read and goes where it points.
 */

const time = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).replace(' ', '').toLowerCase();
const weekday = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(new Date(iso));
const weekdayLong = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(iso));

export function Component() {
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const inbox = useInbox();
  const [digestOpen, setDigestOpen] = useState(false);
  const groups = groupInbox(inbox.data ?? []);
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
    try {
      await markRead();
    } finally {
      await refresh();
    }
  }

  const list = (rows: InboxRow[], when: (iso: string) => string) =>
    rows.map((row) => (
      <li key={row.key}>
        <button type="button" className={s.row} onClick={() => open(row)}>
          <span className={s.circle} aria-hidden="true">
            {row.count > 1 ? row.count : initials(row.title)}
          </span>
          <span className={s.text}>
            {row.title}
            {row.count > 1 ? ` · ${row.count} times` : ''}
          </span>
          <span className={s.time}>{when(row.at)}</span>
          <span className={row.unread ? s.dot : s.noDot} aria-label={row.unread ? 'Unread' : undefined} />
        </button>
      </li>
    ));

  const empty = !inbox.isPending && (inbox.data ?? []).length === 0;

  return (
    <>
      <SubHeader title="Notifications" backTo="/today" action={anyUnread ? { label: 'Mark all read', onClick: () => void markAll() } : undefined} />
      <div className={s.body}>
        {inbox.isError && <p className={s.note}>Couldn&apos;t load your notifications. Check your connection.</p>}
        {empty && <p className={s.note}>Nothing yet. Your reminders and family news will show here.</p>}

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
                    Daily digest
                    <span className={s.sub}>
                      {groups.yesterday.length} {groups.yesterday.length === 1 ? 'update' : 'updates'} from {weekdayLong(groups.yesterday[0]!.at)}
                    </span>
                  </span>
                  <span className={groups.yesterday.some((r) => r.unread) ? s.dot : s.noDot} />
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

        <p className={s.note}>
          Quiet hours 11:30pm to 5am. Reminders move around prayer times. <Link to="/you/settings">Change</Link>
        </p>
      </div>
    </>
  );
}
