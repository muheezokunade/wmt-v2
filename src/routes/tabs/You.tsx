import { Link, useNavigate } from 'react-router-dom';
import { laterFirstDay } from '../../lib/firstDay';
import { GroupSwitch } from '../../app/GroupSwitch';
import { InstallCard } from '../../app/InstallCard';
import { useAdminWho } from '../../app/adminWho';
import { needsYou, useAdminCounts } from '../../lib/adminPages';
import { LoadError, HoldButton, TabHeader, skyEnd } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { apartOn, usePrayersApartFrom } from '../../lib/prayersApartDay';
import { isoDate } from '../../lib/goals';
import { useSpaceRules } from '../../lib/onboarding';
import { signOut, useAuth } from '../../lib/auth';
import { familyTitle, initials, useMyFamily } from '../../lib/families';
import { myBuddy as buddyInDay } from '../../lib/buddy';
import { noFamilyCount, unpairedCount, useAdminMembers } from '../../lib/adminMembers';
import { BELTS, shownBelt, useMyBelt } from '../../lib/belts';
import { useMyCertificates } from '../../lib/certificates';
import { useCanCreateSpace } from '../../lib/createSpace';
import { useLeaveLeft } from '../../lib/grace';
import { useFeeStatus, useMembershipNow } from '../../lib/membership';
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
  const adminMembers = useAdminMembers(space.id, isAdmin);
  const unpaired = adminMembers.data ? unpairedCount(adminMembers.data) : null;
  const day = useMyDay(space.id, auth.user?.id ?? null);
  // SOLO: the buddy from my_day, the same as Today, wherever they are (a buddy in another family, or a solo pair, too).
  const myBuddy = buddyInDay(day.data);
  const canCreateSpace = useCanCreateSpace(Boolean(auth.user)).data === true;
  // G-05: open only once the team turns the coin shop on; until then the row says "soon", as before.
  const shop = useShop(space.id, auth.user?.id ?? null);
  // UX-ADMIN (M-63): the same count as the admin home's "Needs you".
  const adminWho = useAdminWho();
  const adminCounts = useAdminCounts(space.id, isAdmin, adminWho.shop, adminWho.owner);
  const forAdmin = needsYou(adminCounts.data, adminWho, adminMembers.data ? noFamilyCount(adminMembers.data, adminWho.wmt) : adminMembers.isError ? null : 0);
  const waitingForAdmin = forAdmin.rows.reduce((n, r) => n + r.count, 0);
  // #759 review: a count that couldn't be read is never shown as "nothing waiting".
  // The number shows once, as the red badge; the line says only what the badge can't.
  const notChecked = (adminCounts.data || adminCounts.isError) && !forAdmin.complete;
  const adminLine = notChecked
    ? (waitingForAdmin ? 'We couldn’t check everything.' : 'We couldn’t check what’s waiting. Open to try again.')
    : unpaired ? `${unpaired} in a family with no buddy` : 'What needs you, and every admin page';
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
  const mine = useMembershipNow(space.id, userId, !isAdmin);
  // NO-FEE: asked only of a member with no running membership (making it free ends it).
  const feeStatus = useFeeStatus(space.id, userId, !isAdmin && mine !== undefined && !mine.subscription).data;
  const lock = useSpaceRules(space.id).data?.lockTime;   // PAID-UP-TO: "Paid to" by the group's own lock
  const membership = membershipFact(mine?.subscription, isAdmin, zone, Date.now(), mine?.plan?.trial_days, feeStatus === 'no_fee', lock);
  const leave = leaveFact(useLeaveLeft(space.id, userId).data);
  const medals = medalsFact(useMyCertificates(userId).data?.filter((c) => !c.revoked_at).length);
  const buddyDay = buddyToday(myBuddy?.pct, apartOn(usePrayersApartFrom(space.id).data, isoDate(new Date())));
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

  // UX-ADMIN (M-63) and the canvas: one row for everything an admin does, leading with what waits. While something does,
  // it comes before her own rows.
  const admin = (isAdmin || space.role === 'moderator') && (
    <MenuGroup title="Admin">
      {isAdmin
        ? <MenuRow icon="shield" title="Admin tools" to="/admin" count={waitingForAdmin} rest={adminLine} />
        : <MenuRow icon="shield" title="Moderation queue" to="/community/moderation" rest="Reported Community posts to review" />}
    </MenuGroup>
  );

  return (
    <>
      <TabHeader title="You" groups={<GroupSwitch />} unread={unread} settingsTo="/you/settings" initials={myInitials} />
      {/* TABLET and LAPTOP: who she is on the left, everything she opens on the right. One after the other on a phone. */}
      <div className={`${s.body} ${m.columns}`} data-tablet="" data-laptop="from-1024">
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
                      <div className={`${s.barFill} ${i === beltIndex ? s.barNow : ''}`} data-belt={b.name.toLowerCase()} style={{ width: '100%', background: b.color }} />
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
        {day.isSuccess && (
          <section className={`${m.card} ${m.buddy}`} aria-label="Your buddy">
            {myBuddy ? (
              <Link to="/community/family" className={m.row}>
                <span className={m.face} data-on={buddyDay === 'on track today' || undefined} aria-hidden="true">{initials(myBuddy.firstName)}</span>
                <span className={m.words}>
                  <span className={m.eyebrow}>Your buddy</span>
                  <span className={m.title}>{myBuddy.firstName?.trim() || 'No name yet'}</span>
                  <span className={m.line}>{[myBuddy.familyName, buddyDay].filter(Boolean).join(' · ')}</span>
                </span>
                <span className={m.next}><Icon name="next" /></span>
              </Link>
            ) : isAdmin ? (
              <Link to="/admin/families" className={m.row}>
                <span className={m.face} data-none="" aria-hidden="true"><Icon name="person" /></span>
                <span className={m.words}>
                  <span className={m.eyebrow}>Your buddy</span>
                  <span className={m.title}>No buddy yet</span>
                  <span className={m.line}>Admins pair buddies in Families.</span>
                </span>
                <span className={m.next}><Icon name="next" /></span>
              </Link>
            ) : (
              <div className={m.row}>
                <span className={m.face} data-none="" aria-hidden="true"><Icon name="person" /></span>
                <span className={m.words}>
                  <span className={m.eyebrow}>Your buddy</span>
                  <span className={m.title}>No buddy yet</span>
                  <span className={m.line}>An admin will pair you soon.</span>
                </span>
              </div>
            )}
          </section>
        )}

        {waitingForAdmin > 0 && admin}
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

        {!waitingForAdmin && admin}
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

/** The last 7 days as boxes, ending today, so it's never nearly empty on a Monday. Filled and ticked: on track. Ringed: today. */
function LastDays({ spaceId, userId, day }: { spaceId: string; userId: string | null; day: MyDay | undefined }) {
  const days = useMyLastDays(spaceId, userId, day?.day);
  const fresh = Boolean(day && day.stats.xp === 0 && day.stats.best_streak === 0);
  return (
    <section className={`${m.card} ${s.week}`} aria-label="Last 7 days">
      <div className={s.weekHead}>
        <h2>LAST 7 DAYS</h2>
        {/* DAY-ONE: the welcome saves the goals before the rules, and nothing starts until those are accepted. */}
        {day?.day && days.data && <span>{lastSevenLine(days.data, day.day, { fresh, starts: day.has_goals && !day.rules_first, today: day.tasks.length > 0, later: laterFirstDay(day.first_day, day.day) })}</span>}
      </div>
      {notLoaded(days) && <LoadError what="your last 7 days" reads={[days]} />}
      {day?.day && !notLoaded(days) && (
        <ol className={s.weekDays}>
          {lastSevenDays(day.day, days.data ?? []).map((d) => (
            <li key={d.date} data-today={d.state === 'today' || undefined}>
              <span className={s.weekBox} data-state={d.state} aria-hidden="true">
                {/* N-95: a tick on track, a cross missed, a dash for a day that didn't count (leave, a free day). */}
                {d.state && d.state !== 'today' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d={d.state === 'on' ? 'M5 12.5l4.5 4.5L19 7.5' : d.state === 'missed' ? 'M7 7l10 10M17 7L7 17' : 'M7 12h10'} />
                  </svg>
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
