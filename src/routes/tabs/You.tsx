import { Link, useNavigate } from 'react-router-dom';
import { InstallCard } from '../../app/InstallCard';
import { WatchHow } from '../../components/HowTo';
import { LoadError, HoldButton, Row, TabHeader, skyEnd } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { signOut, useAuth } from '../../lib/auth';
import { buddyOf, familyTitle, initials, useMyFamily } from '../../lib/families';
import { myBuddy as buddyInDay } from '../../lib/buddy';
import { unpairedCount, useAdminMembers } from '../../lib/adminMembers';
import { useWaitingPauseRequests } from '../../lib/pauseRequests';
import { useWaitingActionRequests } from '../../lib/actionRequests';
import { BELTS, shownBelt, useMyBelt } from '../../lib/belts';
import { useMyCertificates } from '../../lib/certificates';
import { useCanCreateSpace } from '../../lib/createSpace';
import { useLeaveLeft } from '../../lib/grace';
import { useMembershipNow } from '../../lib/membership';
import { useOwnerSettingsOpen } from '../../lib/ownerSettings';
import { runsWmt, usePlatformConsoleOpen } from '../../lib/platform';
import { WMT_SLUG } from '../../lib/seasonSignups';
import { useMyFriends } from '../../lib/friends';
import { useShop } from '../../lib/shop';
import { liveXp, score, useMustRule, useMyDay, useMyLastDays, type MyDay } from '../../lib/today';
import { useProfile, useMyInitials } from '../../lib/you';
import { buddyToday, lastSevenDays, lastSevenLine, leaveFact, medalsFact, membershipFact } from '../../lib/youFacts';
import { Icon, MenuGroup, MenuRow } from '../you/YouMenu';
import m from '../you/YouMenu.module.css';
import s from '../you/You.module.css';
import { useUnreadCount } from '../../lib/inbox';

const fmt = (n: number) => n.toLocaleString('en-GB');
const coinsLine = (n: number) => `${fmt(n)} ${n === 1 ? 'coin' : 'coins'}`;

/**
 * You (07 C18; YOU-LOOK, the canvas Muheez approved on 22 Dec): profile with streak, XP and belt; the last 7 days; the
 * belt journey; the buddy's card; three short groups of rows, each leading with its live fact; the admin tools; sign out.
 * Streak, XP and the days come from the day engine (D-03) through my_day (D-02).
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
  // INVITE-1: the row shows only where the Space has invites on.
  const invites = useMyFriends(space.id, auth.user?.id ?? null).data?.on === true;
  // XP-NOW: the same live XP as Today, so the two screens never disagree during the day.
  const mustRule = useMustRule(space.id).data ?? true;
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
  // The facts on the rows. Each is left out while it loads or if it can't be read: the row still opens its page.
  const userId = auth.user?.id ?? null;
  const zone = day.data?.time_zone ?? 'Africa/Lagos';
  const membership = membershipFact(useMembershipNow(space.id, userId, !isAdmin)?.subscription, isAdmin, zone);
  const leave = leaveFact(useLeaveLeft(space.id, userId).data);
  const medals = medalsFact(useMyCertificates(userId).data?.filter((c) => !c.revoked_at).length);
  const buddyDay = buddyToday(buddyInDay(day.data?.family)?.pct);
  const coins = shop.data?.open ? coinsLine(shop.data.coins) : day.data ? coinsLine(day.data.stats.coins) : undefined;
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
        {since ? `${family.data ? 'with' : 'With'} ${space.name === 'We Move Tomorrow' ? 'WMT' : space.name} since ${since}` : ''}
      </div>
    </>
  );
  const figures = [{ label: 'day streak', value: streak }, { label: 'XP', value: fmt(xp) }, { label: 'belt', value: belt.name }];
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
      {/* TABLET: who she is on the left, everything she opens on the right. One after the other on a phone. */}
      <div className={`${s.body} ${m.columns}`} data-tablet="">
        <div>
        <section className={`${s.lookProfile} ${m.profile}`} aria-label="Profile" data-sky-end="" data-sky-panel="" ref={skyEnd}>
          {avatar}
          {who}
          {stats}
        </section>

        {noDay ? <LoadError what="your streak, XP and belt" reads={[day]} /> : <LastDays spaceId={space.id} userId={userId} day={day.data} />}

        {!noDay && (
        <section className={`${m.card} ${s.belt}`} aria-label="Belt journey">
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
              <b>{`${fmt(Math.max(0, next.xp - xp))} XP to ${next.name}.`}</b> You earn XP by showing up: 10 for a day on track, 20 for a perfect day, more for reviews, check-ins and goals hit.
            </p>
          )}
        </section>
        )}

        </div>
        <div>
        {/* MY-BUDDY: who your buddy is, on a card of its own; no buddy yet says what happens next. */}
        {family.isSuccess && (
          <section className={`${m.card} ${m.buddy}`} aria-label="Your buddy">
            {myBuddy && family.data ? (
              <Link to="/community/family" className={m.row}>
                <span className={m.face} data-on={buddyDay === 'on track today' || undefined} aria-hidden="true">{initials(myBuddy.firstName)}</span>
                <span className={m.words}>
                  <span className={m.eyebrow}>Your buddy</span>
                  <span className={m.title}>{myBuddy.firstName?.trim() || 'No name yet'}</span>
                  <span className={m.line}>{familyTitle(family.data.name)}{buddyDay ? ` · ${buddyDay}` : ''}</span>
                </span>
                <span className={m.next}><Icon name="next" /></span>
              </Link>
            ) : (
              <div className={m.row}>
                <span className={m.face} data-none="" aria-hidden="true"><Icon name="person" /></span>
                <span className={m.words}>
                  <span className={m.eyebrow}>Your buddy</span>
                  <span className={m.title}>No buddy yet</span>
                  <span className={m.line}>{isAdmin ? 'Admins pair buddies in Families.' : 'An admin will pair you within 24 hours.'}</span>
                </span>
              </div>
            )}
          </section>
        )}

        <MenuGroup title="Your account">
          {/* G-05: the shop is named only where it's open; the balance shows either way. */}
          <MenuRow icon="coins" title="Coins" to="/you/shop" fact={coins} rest={shop.data?.open ? 'shop and history' : 'earned and spent'} />
          <MenuRow icon="card" title="Membership" to="/you/membership" {...membership} />
          <MenuRow icon="moon" title="Leave and grace" to="/you/grace" {...leave} />
          {/* INVITE-1: only where the group has it on. */}
          {invites && <MenuRow icon="invite" title="Invite a friend" to="/you/invite" rest="Coins when a friend joins and pays" />}
          {canCreateSpace && <MenuRow icon="group" title="Start a group" to="/spaces/new" rest="Your own people, with your own rules" />}
        </MenuGroup>
        <MenuGroup title="Your record">
          <MenuRow icon="bars" title="History and insights" to="/you/history" rest="Every day since you joined" />
          <MenuRow icon="medal" title="Medals and certificates" to="/you/certificates" {...medals} />
        </MenuGroup>

        {canModerate && (
        <div className={s.rows}>
          {canModerate && <p className={s.adminLabel}>ADMIN</p>}
          {/* HOWTO-VIDEOS: at the top of the admin tools, the two admin videos. */}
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
          {isAdmin && <Row title="Slept-off days" subline="Who reopened a missed day this month" to="/admin/slept-off" />}
          {isAdmin && shop.data?.open && <Row title="Shop requests" subline="Requests, rewards and stock" to="/admin/shop" />}
          {isAdmin && <Row title="Events" subline="Set up events and see who registered" to="/admin/events" />}
          {isAdmin && space.slug === WMT_SLUG && <Row title="Who signed up" subline="Everyone from the 2027 Join page" to="/admin/signed-up" />}
          {runsWmt(space) && <Row title="Sign-ups" subline="Open or close WMT 2027 sign-ups" to="/admin/sign-ups" />}
          {isAdmin && <Row title="Invites" subline="Who brought whom, and their coins" to="/admin/invites" />}
          {isAdmin && <Row title="Problems" subline="What members reported from Settings" to="/admin/problems" />}
          {canModerate && <Row title="Moderation queue" subline="Reported Community posts to review" to="/community/moderation" />}
        </div>
        )}

        <MenuGroup title="Help and settings">
          <MenuRow icon="video" title="How-to videos" to="how-to" rest="Short videos with subtitles" />
          <MenuRow icon="gear" title="Settings and covenant" to="/you/settings" rest="Profile, privacy, your data" />
        </MenuGroup>

        <InstallCard alwaysOffer />

        {/* UI-MOTION: press and hold to sign out (an ordinary tap with the motion switch off). */}
        <HoldButton
          bare
          className={m.signOut}
          onConfirm={() => {
            void signOut().then(() => navigate('/signin', { replace: true }));
          }}
        >
          <Icon name="leave" size={18} /> Sign out
        </HoldButton>
        </div>
      </div>
    </>
  );
}

/** The last 7 days as boxes, ending today, so it's never nearly empty on a Monday. Filled: on track. Ringed: today. */
function LastDays({ spaceId, userId, day }: { spaceId: string; userId: string | null; day: MyDay | undefined }) {
  const days = useMyLastDays(spaceId, userId, day?.day);
  const fresh = Boolean(day && day.stats.xp === 0 && day.stats.best_streak === 0);
  return (
    <section className={`${m.card} ${s.week}`} aria-label="Last 7 days">
      <div className={s.weekHead}>
        <h2>LAST 7 DAYS</h2>
        {day?.day && days.data && <span>{lastSevenLine(days.data, day.day, { fresh, starts: day.has_goals, today: day.tasks.length > 0 })}</span>}
      </div>
      {notLoaded(days) && <LoadError what="your last 7 days" reads={[days]} />}
      {day?.day && !notLoaded(days) && (
        <ol className={s.weekDays}>
          {lastSevenDays(day.day, days.data ?? []).map((d) => (
            <li key={d.date} data-today={d.state === 'today' || undefined}>
              <span className={s.weekBox} data-state={d.state} aria-hidden="true">
                {d.state === 'on' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                )}
              </span>
              <span className={s.weekLetter} aria-hidden="true">{d.letter}</span>
              <span className={s.weekSaid}>{d.said}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
