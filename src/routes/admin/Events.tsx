import { useState } from 'react';
import { useSpace } from '../../app/space';
import { Button, ScreenSkeleton, SubHeader } from '../../components/ui';
import { GSN, pillarsLabel, registrationsCsv, searchRegistrations, useAdminEvent, type AdminEvent } from '../../lib/events';
import s from './Events.module.css';

const when = (at: string) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Lagos',
}).format(new Date(at));

function download(data: AdminEvent) {
  const blob = new Blob(['\uFEFF', registrationsCsv(data.registrations)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'wmt-goal-setting-night-2027-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The list itself, also used by tests and the /dev preview. */
export function EventsScreen({ data, onExport }: { data: AdminEvent; onExport: () => void }) {
  const [query, setQuery] = useState('');
  const rows = searchRegistrations(data.registrations, query);
  return (
    <div className={s.body}>
      <h2 className={s.h2}>{GSN.title}</h2>
      <p className={s.muted}>Wednesday 30 December, 8:00pm WAT</p>
      <p className={s.count} aria-live="polite"><strong>{data.count}</strong> {data.count === 1 ? 'person has' : 'people have'} registered</p>
      <div className={s.tools}>
        <label className={s.search}>
          <span>Search</span>
          <input type="search" value={query} placeholder="Name, email or WhatsApp" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <Button variant="secondary" disabled={data.count === 0} onClick={onExport}>Export CSV</Button>
      </div>
      {data.count === 0 && <p className={s.muted}>No one has registered yet.</p>}
      {data.count > 0 && rows.length === 0 && <p className={s.muted}>No one matches “{query.trim()}”.</p>}
      {rows.length > 0 && (
        <ul className={s.list} aria-label="Registrations">
          {rows.map((r) => (
            <li key={r.email}>
              <span className={s.name}>{r.first_name} {r.last_name}</span>
              <span className={s.line}>{r.email} · {r.whatsapp}</span>
              <span className={s.line}>
                {r.gender === 'brother' ? 'Brother' : 'Sister'} · {pillarsLabel(r.pillars)} · {when(r.created_at)}
                {r.source === 'import' ? ' · from the old page' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** /admin/events (GSN-2027): owners and admins, after the second sign-in step (the admin gate and the RPC both ask). */
export function Component() {
  const space = useSpace();
  const isAdmin = space.role === 'owner' || space.role === 'admin';
  const list = useAdminEvent(GSN.key, isAdmin && space.slug === 'wmt');
  return (
    <>
      <SubHeader title="Events" subline="Who registered" backTo="/you" />
      {!isAdmin && <div className={s.body}><p className={s.muted}>Only the Space’s owner and admins see this.</p></div>}
      {isAdmin && space.slug !== 'wmt' && <div className={s.body}><p className={s.muted}>This Space has no events yet.</p></div>}
      {isAdmin && list.isPending && space.slug === 'wmt' && <ScreenSkeleton label="Loading registrations" hero={false} rows={4} />}
      {isAdmin && list.isError && !list.data && (
        <div className={s.body}>
          <p role="alert">We couldn’t load the registrations. Check your connection.</p>
          <Button variant="secondary" disabled={list.isFetching} onClick={() => void list.refetch()}>Try again</Button>
        </div>
      )}
      {list.data && <EventsScreen data={list.data} onExport={() => download(list.data)} />}
    </>
  );
}
