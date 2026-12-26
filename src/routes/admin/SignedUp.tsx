import { useState } from 'react';
import { useSpace } from '../../app/space';
import { buttonClass } from '../../components/ui/buttonClass';
import { Button, ScreenSkeleton, SubHeader } from '../../components/ui';
import { emailLink, findSignups, followUpText, signupsCsv, STAGE_WORDS, useSeasonSignups, whatsappLink, type SeasonSignup, type SignupFilter } from '../../lib/seasonSignups';
import a from './Admin.module.css';
import s from './Events.module.css';
import w from './SignedUp.module.css';

const PAGE = 50;
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date(iso));

function download(rows: SeasonSignup[]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', signupsCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'wmt-sign-ups-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** /admin/signed-up (ADMIN-SIGNUPS): everyone who signed up on the Join page, newest first. Read-only. */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const list = useSeasonSignups(space.id, allowed);
  return (
    <>
      <SubHeader title="Who signed up" subline="From the 2027 Join page" backTo="/you" />
      <div className={a.body}>
        {!allowed ? <p className={a.empty}>Only the group&apos;s owner and admins can see who signed up.</p>
          : list.isPending ? <ScreenSkeleton label="Loading sign-ups" hero={false} rows={6} />
            : list.data === undefined ? (
              <>
                <p className={a.errors} role="alert">We couldn&apos;t load the sign-ups. Check your connection and try again.</p>
                <Button variant="secondary" onClick={() => void list.refetch()}>Try again</Button>
              </>
            ) : <SignedUp rows={list.data} onExport={download} owner={space.role === 'owner'} />}
      </div>
    </>
  );
}

/** OWNER-ONLY: emails, numbers and the export are the owner's. An admin sees who signed up and what they chose. */
export function SignedUp({ rows, onExport, owner = true }: { rows: SeasonSignup[]; onExport: (rows: SeasonSignup[]) => void; owner?: boolean }) {
  const [filter, setFilter] = useState<SignupFilter>('all');
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState(1);
  const joined = rows.filter((r) => r.joined).length;
  const unfinished = rows.filter((r) => r.stage).length;
  const found = findSignups(rows, filter, query);
  const shown = found.slice(0, pages * PAGE);
  const FILTERS: Array<[SignupFilter, string]> = [['all', `All ${rows.length}`], ['unfinished', `Didn’t finish ${unfinished}`], ['joined', `In WMT ${joined}`]];

  if (rows.length === 0) return <p className={a.empty}>No one has signed up yet.</p>;
  return (
    <>
      <div className={a.filters} role="group" aria-label="Show">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} className={`${a.filter} ${filter === id ? a.filterOn : ''}`}
            onClick={() => { setFilter(id); setPages(1); }}>{label}</button>
        ))}
      </div>
      <div className={s.tools} style={{ marginTop: 16 }}>
        <label className={s.search}>
          <span>Search</span>
          <input type="search" className={a.input} value={query} placeholder={owner ? 'Name, email or WhatsApp' : 'Name'} onChange={(e) => { setQuery(e.target.value); setPages(1); }} />
        </label>
        {owner && <Button variant="secondary" disabled={found.length === 0} onClick={() => onExport(found)}>Export CSV</Button>}
      </div>
      <p className={a.summary} role="status">
        {found.length === 0 ? 'No one matches.' : `Showing ${shown.length} of ${found.length}.${owner ? ' The export has everyone found.' : ''}`}
      </p>
      {filter === 'unfinished' && found.length > 0 && (
        <p className={a.summary}>Who stopped halfway, an hour or more ago, and where. Not anyone inactive, or anyone whose account came over from 2026.{owner ? ' Message them from their row.' : ''}</p>
      )}
      {shown.length > 0 && (
        <ul className={s.list} aria-label="Sign-ups">
          <li className={w.head} aria-hidden="true"><span>Name</span><span>{owner ? 'Email and WhatsApp' : 'Contact'}</span><span>Focus</span><span>Signed up</span></li>
          {shown.map((r) => (
            <li key={r.id} className={w.row}>
              <span className={s.name}>
                {r.first_name}{r.joined && !r.stage ? <span className={`${a.badge} ${a.badgeOk}`} style={{ marginLeft: 8 }}>IN WMT</span> : null}
                {/* UNFINISHED-SIGN-UPS: where they stopped. */}
                {r.stage && <span className={w.stage}>{STAGE_WORDS[r.stage]}</span>}
              </span>
              <span className={s.line}>
                {owner ? (r.whatsapp ? `${r.email} · ${r.whatsapp}` : `${r.email} · no number: they didn’t use the Join form`) : 'The owner has their contact details'}
                {owner && r.stage && (
                  <span className={w.reach}>
                    {r.whatsapp && <a className={buttonClass('secondary', false, w.reachLink)} href={whatsappLink(r.whatsapp, followUpText({ first_name: r.first_name, stage: r.stage }))} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${r.first_name}`}>WhatsApp</a>}
                    {r.email && <a className={buttonClass('secondary', false, w.reachLink)} aria-label={`Email ${r.first_name}`} href={emailLink(r.email, followUpText({ first_name: r.first_name, stage: r.stage }))}>Email</a>}
                  </span>
                )}
              </span>
              <span className={s.line}>{r.focus.join(', ')}</span>
              <span className={s.line}>{day(r.created_at)}{r.invited_by ? ` · invited by ${r.invited_by}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
      {found.length > shown.length && (
        <Button variant="secondary" block className={w.more} onClick={() => setPages((n) => n + 1)}>Show {Math.min(PAGE, found.length - shown.length)} more</Button>
      )}
    </>
  );
}
