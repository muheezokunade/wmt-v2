import { useNavigate } from 'react-router-dom';
import { InstallCard } from '../../app/InstallCard';
import { WatchHow } from '../../components/HowTo';
import { useAdminWho } from '../../app/adminWho';
import { needsYou, useAdminCounts } from '../../lib/adminPages';
import home from '../admin/Home.module.css';
import { LoadError, Hero, HoldButton, Row, TabHeader, skyEnd, useThemed } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { signOut, useAuth } from '../../lib/auth';
import { buddyOf, familyTitle, initials, useMyFamily } from '../../lib/families';
import { NO_BUDDY, buddyLine } from '../../lib/buddy';
import { unpairedCount, useAdminMembers } from '../../lib/adminMembers';
import { useWaitingPauseRequests } from '../../lib/pauseRequests';
import { useWaitingActionRequests } from '../../lib/actionRequests';
import { BELTS, shownBelt, useMyBelt } from '../../lib/belts';
import { useCanCreateSpace } from '../../lib/createSpace';
import { useOwnerSettingsOpen } from '../../lib/ownerSettings';
import { runsWmt, usePlatformConsoleOpen } from '../../lib/platform';
import { WMT_SLUG } from '../../lib/seasonSignups';
import { useMyFriends } from '../../lib/friends';
import { count, useShop } from '../../lib/shop';
import { liveXp, mondayOf, score, useBeforeDayOne, useMustRule, useMyDay, useMyWeekDays } from '../../lib/today';
import { useProfile, useMyInitials } from '../../lib/you';
import s from '../you/You.module.css';
import { useUnreadCount } from '../../lib/inbox';

const fmt = (n: number) => n.toLocaleString('en-GB');

/**
 * You (07 C18; canvas You): profile with streak, belt and XP; this week; belt journey; rows;
 * sign out. Streak, XP and this week come from the day engine (D-03) through my_day (D-02).
 * Medals and certificates share one row (SHOW-REWARDS); the medal case shows once VITE_MEDALS is on.
 */
export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const auth = useAuth();
  const navigate = useNavigate();
  const space = useSpace();
  const profile = useProfile(auth.user?.id ?? null);
  const family = useMyFamily(space.id, auth.user?.id ?? null);
  const isAdmin = space.role === 'owner' || space.role === 'admin';
  // MY-BUDDY: the primary buddy (kind 'buddy'), and for admins how many members still have none.
  const myBuddy = family.data && auth.user ? buddyOf(family.data, auth.user.id) : null;
  const adminMembers = useAdminMembers(space.id, isAdmin);
  const unpaired = adminMembers.data ? unpairedCount(adminMembers.data) : null;
  // PAUSE-REQUEST: how many pause requests wait for an admin.
  // CHANGE-REQUEST: and change or delete requests, in the same Requests list.
  const waitingPauses = (useWaitingPauseRequests(space.id, isAdmin).data ?? 0) + (useWaitingActionRequests(space.id, isAdmin).data ?? 0);
  const canModerate = isAdmin || space.role === 'moderator';

  const day = useMyDay(space.id, auth.user?.id ?? null);
  const ownerSettings = useOwnerSettingsOpen(space.id, space.role === 'owner').data === true;
  const platform = usePlatformConsoleOpen(space).data === true;
  const canCreateSpace = useCanCreateSpace(Boolean(auth.user)).data === true;
  // G-05: open only once the team turns the coin shop on; until then the row says "soon", as before.
  const shop = useShop(space.id, auth.user?.id ?? null);
  // UX-ADMIN (M-63): the same count as the admin home's "Needs you".
  const adminWho = useAdminWho();
  const adminCounts = useAdminCounts(space.id, isAdmin, adminWho.shop, adminWho.owner);
  const forAdmin = needsYou(adminCounts.data, adminWho);
  const waitingForAdmin = forAdmin.rows.reduce((n, r) => n + r.count, 0);
  // #759 review: a count that couldn't be read is never shown as "nothing waiting".
  // UX pass: the number once, as the admin home's red badge; the line says only what the badge can't.
  const adminSubline = !adminCounts.data || forAdmin.complete
    ? 'What needs you, and every admin page'
    : (waitingForAdmin ? 'We couldn’t check everything.' : 'We couldn’t check what’s waiting. Open to try again.');
  // INVITE-1: the row shows only where the Space has invites on.
  const invites = useMyFriends(space.id, auth.user?.id ?? null).data?.on === true;
  // XP-NOW: the same live XP as Today, so the two screens never disagree during the day.
  const mustRule = useMustRule(space.id).data ?? true;
  const beforeDayOne = useBeforeDayOne(space.id, auth.user?.id ?? null, day.data);
  const dayTasks = day.data?.tasks ?? [];
  const daySc = score(dayTasks.filter((t) => t.done).length, dayTasks.length, day.data?.standard_pct ?? 80,
    dayTasks.filter((t) => t.must && !t.done).length, mustRule);
  const xp = day.data ? liveXp(day.data.stats.xp, { closed: Boolean(day.data.result), dayOff: Boolean(day.data.day_off), perfect: daySc.perfect, met: daySc.met }) : 0;
  // Not "0 day streak, White belt" when her day couldn't be read.
  const noDay = notLoaded(day);
  const streak = day.data?.stats.streak ?? 0;
  // Dec-45: the belt reached, which can be below what XP says for a member held at their old belt.
  const reached = useMyBelt(space.id, auth.user?.id ?? null).data?.belt;
  const belt = shownBelt(xp, reached);
  const beltIndex = BELTS.findIndex((b) => b.name === belt.name);
  const next = BELTS[beltIndex + 1];
  const themed = useThemed();
  const name = profile.data ? profile.data.first_name?.trim() || 'Your name' : '\u00a0';
  const since = profile.data ? new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(profile.data.created_at)) : '';

  const avatar = (
    <span className={s.avatar} aria-hidden="true">
      <span className={s.avatarFace}>{initials(profile.data?.first_name ?? null)}</span>
    </span>
  );
  const who = (
    <>
      <div className={s.name}>{name}</div>
      <div className={s.since}>
        {family.data ? `${familyTitle(family.data.name)} · ` : ''}
        {since ? `with ${space.name === 'We Move Tomorrow' ? 'WMT' : space.name} since ${since}` : ''}
      </div>
    </>
  );
  const beltFigure = { label: 'belt', value: belt.name };
  const xpFigure = { label: 'XP', value: fmt(xp) };
  // Dawn and Dusk keep Today's order: streak, XP, belt.
  const figures = [{ label: 'day streak', value: streak }, ...(themed ? [xpFigure, beltFigure] : [beltFigure, xpFigure])];
  const stats = (
    <div className={s.stats}>
      {figures.map((f) => (
        <div key={f.label}>
          <div className={s.statValue}>{noDay ? '–' : f.value}</div>
          <div className={s.statLabel}>{f.label}</div>
        </div>
      ))}
    </div>
  );

  return (
    <>
      <TabHeader title="You" unread={unread} settingsTo="/you/settings" initials={myInitials} />
      <div className={s.body}>
        {themed ? (
          <section className={s.lookProfile} aria-label="Profile" data-sky-end="" ref={skyEnd}>
            {avatar}
            {who}
            {stats}
          </section>
        ) : (
          <>
            <section className={s.profile} aria-label="Profile">
              {avatar}
              {stats}
            </section>
            {who}
          </>
        )}

        {noDay ? <LoadError what="your streak, XP and belt" reads={[day]} /> : themed ? (
          <WeekCard spaceId={space.id} userId={auth.user?.id ?? null} day={day.data?.day} onTrack={day.data?.week.on_track ?? 0} before={beforeDayOne} />
        ) : (
          <div className={s.heroBleed}>
            <Hero label="THIS WEEK" value={day.data?.week.on_track ?? 0} unit=" of 7 days" line={beforeDayOne ?? 'on track'} />
          </div>
        )}

        {!noDay && (
        <section className={s.belt} aria-label="Belt journey">
          <div className={s.beltHead}>
            <h2>{belt.name} belt</h2>
            {next && (
              <span>
                {fmt(xp)} of {fmt(next.xp)} XP
              </span>
            )}
          </div>
          <div className={s.bars}>
            {BELTS.map((b, i) => {
              const fill = i < beltIndex + 1 ? 100 : i === beltIndex + 1 && next ? Math.max(0, Math.min(100, Math.round(((xp - belt.xp) / (next.xp - belt.xp)) * 100))) : 0;
              return (
                <div key={b.name}>
                  <div className={s.bar}>
                    {/* UI audit finding 35: the belt in progress shows its progress in accent, never less than 4px. */}
                    {i <= beltIndex ? (
                      <div className={s.barFill} style={{ width: '100%', background: b.color }} />
                    ) : i === beltIndex + 1 && next ? (
                      <div className={s.barFill} style={{ width: `max(4px, ${fill}%)`, background: 'var(--accent)' }} />
                    ) : null}
                  </div>
                  <div className={`${s.barName} ${i === beltIndex ? s.current : ''}`}>{b.name}</div>
                </div>
              );
            })}
          </div>
          {next && (
            <p className={s.beltText}>
              {`${fmt(Math.max(0, next.xp - xp))} XP to ${next.name}.`} You earn XP by
              showing up: 10 for a day on track, 20 for a perfect day, more for reviews, check-ins and goals hit.
            </p>
          )}
        </section>
        )}

        <div className={s.rows}>
          {/* MY-BUDDY: who your buddy is, at the top; no buddy yet says what happens next. */}
          {myBuddy && family.data
            ? <Row title="Your buddy" subline={buddyLine(myBuddy.firstName?.trim() || 'Your buddy', family.data.name)} to="/community/family" />
            : family.isSuccess && <Row title="Your buddy" subline={NO_BUDDY} />}
          {/* HOWTO-VIDEOS: near the top, for anyone finding their way around. */}
          <Row title="How-to videos" subline="Signing in, Today, goals and more, with subtitles" to="how-to" />
          <Row title="Leave and grace" subline="Leave days, pardons and support" to="/you/grace" />
          {/* Finding 35: rows that don't open anything yet say so instead of looking tappable. */}
          {shop.data?.open
            ? <Row title="Coin shop" subline="Rewards for coins you've earned" value={count(shop.data.coins)} to="/you/shop" />
            : <Row title="Coins" subline="Your balance, what you earned and spent" value={noDay ? undefined : count(day.data?.stats.coins ?? 0)} to="/you/shop" />}
          {/* FINISH-YOU: History and insights. INVITE-1: Invite a friend, where the Space has it on. */}
          <Row title="History and insights" subline="Every day since you joined, streaks and months" to="/you/history" />
          {invites && <Row title="Invite a friend" subline="Coins when a friend you invite joins and pays" to="/you/invite" />}
          {canCreateSpace && <Row title="Start your own group" subline="Your own people, with your own rules" to="/spaces/new" />}
          <Row title="Membership" subline="Plan, payments and receipts" to="/you/membership" />
          {/* SHOW-REWARDS: one row for both; the medal case opens from the certificates page. */}
          <Row title="Medals and certificates" subline="Every belt and milestone, earned or still ahead" to="/you/certificates" />
          <Row title="Settings and covenant" subline="Profile, privacy, your data" to="/you/settings" />
          {canModerate && <p className={s.adminLabel}>ADMIN</p>}
          {/* UX-ADMIN (M-63): the admin home first, with how many things wait for an admin. Its own entry at the top of
              You waits for the redesign of You. */}
          {isAdmin && (
            <Row title="Admin home"
              subline={adminSubline}
              value={waitingForAdmin ? <span className={`${home.count} ${home.waiting}`} aria-label={`${waitingForAdmin} waiting`}>{waitingForAdmin}</span> : undefined} to="/admin" />
          )}
          {/* HOWTO-VIDEOS: the two admin videos. P-44: as two outlined buttons with a play icon, not small links. */}
          {isAdmin && (
            <div className={s.adminHowTo}>
              <WatchHow id="07-admin-daily-round" label="Watch: the daily round (47s)" />
              <WatchHow id="08-admin-members" label="Watch: managing members (37s)" />
            </div>
          )}
          {platform && <Row title="All groups" subline="Every group on WMT: prices, pausing" to="/admin/platform" />}
          {ownerSettings && <Row title="Group settings" subline="Its name, rules, price and invite links" to="/admin/space" />}
          {isAdmin && (
            <Row
              title="Members"
              subline={unpaired ? `Everyone's week and membership · ${unpaired} without a buddy` : "Everyone's week, family, buddy and membership"}
              to="/admin/members"
            />
          )}
          {isAdmin && <Row title="Payments" subline="Membership fees, refunds and exports" to="/admin/payments" />}
          {isAdmin && <Row title="Families" subline="Build families and pair buddies" to="/admin/families" />}
          {isAdmin && <Row title="Free days" subline="Eid and other days that don't count" to="/admin/free-days" />}
          {isAdmin && <Row title="Missed days" subline="Confirm voice notes and donation proofs" to="/admin/missed-days" />}
          {isAdmin && <Row title="Extensions" subline="Requests for more time" to="/admin/extensions" />}
          {isAdmin && (
            <Row title="Requests" subline={waitingPauses ? `${waitingPauses} waiting for an answer` : 'Pauses and action changes, with their history'}
              value={waitingPauses ? String(waitingPauses) : undefined} to="/admin/requests" />
          )}
          {isAdmin && <Row title="Slept-off days" subline="Who reopened a missed day" to="/admin/slept-off" />}
          {isAdmin && shop.data?.open && <Row title="Shop requests" subline="Requests, rewards and stock" to="/admin/shop" />}
          {isAdmin && <Row title="Events" subline="Set up events and see who registered" to="/admin/events" />}
          {isAdmin && space.slug === WMT_SLUG && <Row title="Who signed up" subline="Everyone from the 2027 Join page" to="/admin/signed-up" />}
          {runsWmt(space) && <Row title="Sign-ups" subline="Open or close WMT 2027 sign-ups" to="/admin/sign-ups" />}
          {isAdmin && <Row title="Invites" subline="Who brought whom, and their coins" to="/admin/invites" />}
          {isAdmin && <Row title="Problems" subline="What members reported from Settings" to="/admin/problems" />}
          {canModerate && <Row title="Moderation queue" subline="Reported Community posts to review" to="/community/moderation" />}
        </div>

        <InstallCard alwaysOffer />

        {/* UI-MOTION: press and hold to sign out (an ordinary tap with the motion switch off). */}
        <HoldButton
          bare
          className={s.signOut}
          onConfirm={() => {
            void signOut().then(() => navigate('/signin', { replace: true }));
          }}
        >
          Sign out
        </HoldButton>
      </div>
    </>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Dawn and Dusk: the week as seven boxes (docs/design/themes/screens). Filled: on track. Ringed: today. */
function WeekCard({ spaceId, userId, day, onTrack, before }: { spaceId: string; userId: string | null; day: string | undefined; onTrack: number; before: string | null }) {
  const week = useMyWeekDays(spaceId, userId, day);
  const monday = day ? new Date(mondayOf(day) + 'T00:00:00Z') : null;
  return (
    <section className={s.week} aria-label="This week">
      <div className={s.weekHead}>
        <h2>THIS WEEK</h2>
        {/* B-01: no "0 of 7" when the week didn't load; the error below says so instead. */}
        {!notLoaded(week) && <span>{before ?? `${onTrack} of 7 days on track`}</span>}
      </div>
      {notLoaded(week) && <LoadError what="your week" reads={[week]} />}
      {monday && !notLoaded(week) && (
        <ol className={s.weekDays}>
          {WEEKDAYS.map((label, i) => {
            const date = new Date(monday.getTime() + i * 86_400_000).toISOString().slice(0, 10);
            const status = week.data?.find((r) => r.day === date)?.status;
            const on = status === 'met' || status === 'perfect';
            const state = date === day ? 'today' : date > day! ? 'to come' : on ? 'on track' : status === 'missed' ? 'missed' : status ? "didn't count" : 'no result';
            return (
              <li key={date}>
                <span className={s.weekBox} data-state={date === day ? 'today' : on ? 'on' : date < day! ? 'past' : undefined} aria-hidden="true">
                  {on && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  )}
                </span>
                <span className={s.weekLetter} aria-hidden="true">{label[0]}</span>
                <span className={s.weekSaid}>{label}: {state}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
