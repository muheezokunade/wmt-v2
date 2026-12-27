import { Link } from 'react-router-dom';
import { Button, Row, ScreenSkeleton, SubHeader } from '../../components/ui';
import { WatchHow } from '../../components/HowTo';
import { useAdminWho } from '../../app/adminWho';
import { useSpace } from '../../app/space';
import { CODES_WARN, DAILY_EMAILS, adminGroupsFor, needsYou, useAdminCounts, useSignInCodes } from '../../lib/adminPages';
import { noFamilyCount, unpairedCount, useAdminMembers } from '../../lib/adminMembers';
import { useSpaceRules } from '../../lib/onboarding';
import s from './Home.module.css';

/**
 * /admin (UX-ADMIN, M-63): the admin home. "Needs you" first, each queue with how many wait in it, most urgent
 * first; then every admin page this person can open, grouped as in the laptop menu.
 */
export function Component({ href = (to: string) => to }: { href?: (to: string) => string }) {
  const space = useSpace();
  const who = useAdminWho();
  const counts = useAdminCounts(space.id, who.admin, who.shop, who.owner);
  const codes = useSignInCodes(space.id, who.admin).data ?? 0;
  const groups = adminGroupsFor(who);
  // MY-BUDDY: how many members have no buddy, beside the page that lists them.
  const members = useAdminMembers(space.id, who.admin);
  const unpaired = members.data ? unpairedCount(members.data) : 0;
  const { rows, complete } = needsYou(counts.data, who, members.data ? noFamilyCount(members.data, who.wmt) : members.isError ? null : 0);
  const waiting = rows.reduce((n, r) => n + r.count, 0);
  // PARDON-NO-PANEL (Reviewer, #830 27 Dec c663): with pardons on, a panel of fewer than three who can vote means nobody
  // can ask for one. Said once, here, with the way to Members.
  const rules = useSpaceRules(space.id);
  const panel = members.data ? members.data.filter((m) => m.pardon_reviewer && m.status !== 'inactive').length : null;
  return (
    <>
      <SubHeader title="Admin" subline={space.name} backTo={href('/you')} />
      <div className={s.body}>
        {!who.admin && !who.moderator && <p className={s.calm}>Only the group’s owner and admins see this.</p>}
        {/* EMAIL-LIMIT: codes come out of about DAILY_EMAILS emails a day. After that a newcomer can only use Google. */}
        {who.admin && codes >= CODES_WARN && (
          <p className={s.codes} role="status">
            <b>Sign-in emails are running low.</b> {codes} people were sent a code in the last 24 hours, and about{' '}
            {DAILY_EMAILS} emails can go in a day. Ask newcomers to tap Continue with Google: it needs no email.
          </p>
        )}
        {who.admin && rules.data?.pardon && panel !== null && panel < 3 && (
          <p className={s.codes} role="status">
            <b>Pardons need a panel of 3.</b> {panel === 0 ? 'Nobody is' : panel === 1 ? 'One member is' : 'Two members are'} on it now, so
            nobody can ask for a pardon. <Link to={href('/admin/members')}>Choose them in Members</Link>.
          </p>
        )}
        {who.admin && (
          <section aria-labelledby="needs-you">
            <h2 className={s.h2} id="needs-you">Needs you</h2>
            {counts.isPending && <ScreenSkeleton label="Counting what's waiting" hero={false} rows={3} />}
            {counts.isError && !counts.data && (
              <>
                <p role="alert" className={s.calm}>We couldn’t count what’s waiting. Check your connection.</p>
                <Button variant="secondary" disabled={counts.isFetching} onClick={() => void counts.refetch()}>Try again</Button>
              </>
            )}
            {/* #759 review: "nothing is waiting" only when every count was read. */}
            {/* Payments lists its own, too much to read here each minute. */}
            {counts.data && complete && !members.isPending && waiting === 0 && <p className={s.calm}>Nothing is waiting for you here.{who.owner ? ' Payments has its own list of things to sort out.' : ''}</p>}
            {counts.data && waiting > 0 && rows.filter((r) => r.count > 0).map((r) => (
              <Row key={r.to} title={r.label} subline={r.subline} to={href(r.to)}
                value={<span className={`${s.count} ${s.waiting}`} aria-label={`${r.count} waiting`}>{r.count}</span>} />
            ))}
            {counts.data && !complete && (
              <>
                <p role="alert" className={s.calm}>We couldn’t check everything. Check your connection.</p>
                <Button variant="secondary" disabled={counts.isFetching} onClick={() => { void counts.refetch(); if (members.isError) void members.refetch(); }}>Try again</Button>
              </>
            )}
          </section>
        )}
        {/* HOWTO-VIDEOS: the two admin videos, moved here from You with the rest of the admin tools. */}
        {who.admin && (
          <div className={s.howTo}>
            <WatchHow id="07-admin-daily-round" label="Watch: the daily round (47s)" />
            <WatchHow id="08-admin-members" label="Watch: managing members (37s)" />
          </div>
        )}
        <div className={s.groups}>
          {groups.map((g) => (
            <section key={g.title} aria-labelledby={`admin-home-${g.title}`}>
              <h2 className={s.h2} id={`admin-home-${g.title}`}>{g.title}</h2>
              {g.pages.map((p) => <Row key={p.to} title={p.label} subline={p.to === '/admin/members' && unpaired ? `${unpaired} in a family with no buddy · everyone’s week and membership` : p.subline} to={href(p.to)} />)}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
