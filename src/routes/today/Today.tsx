import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { GroupSwitch } from '../../app/GroupSwitch';
import { LoadError, Button, ButtonLink, HelpButton, ScreenSkeleton, Sheet, StoryCircle, storyStatus, TabHeader, Tag, skyEnd } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { markBeltSeen, myBeltKey, shownBelt, useMyBelt } from '../../lib/belts';
import { familyTitle, initials } from '../../lib/families';
import { useAfterPaint } from '../../lib/afterPaint';
import { useClosedToday } from '../../lib/closedToday';
import { missCard, useMyMissItems } from '../../lib/missed';
import { canSleptOff, useSleptOff } from '../../lib/sleptOff';
import { QUIET_DAYS, useFamilySpace } from '../../lib/familySpace';
import { tooFewDays, monthLabel, reviewMonthFor, useMonthRecap } from '../../lib/monthReview';
import { isPaymentsConfigured, naira, useMembershipNowRead } from '../../lib/membership';
import { blockedNotice, fetchOverdue, overdueCard, overdueKey, useMyOverdue } from '../../lib/overdue';
import { useOnboarding, welcomeProgress } from '../../lib/onboardingState';
import { useShareCard } from '../../components/useShareCard';
import { STREAK_MILESTONES } from '../../lib/streaks';
import { anyWaiting, flushTicks, onTicksElsewhere, pendingFor, queueTick, unsavedFor, type PendingTick } from '../../lib/ticks';
import { holdUpdates } from '../../app/appUpdate';
import { clockIn, hoursIn, missedLine, myDayKey, score, taskHour, taskWhen, useMustRule, useMyDay, useMyTomorrow, type DayTask, type MyDay, type PrayerHours, liveXp, mustLeftWords } from '../../lib/today';
import { formatHours } from '../../lib/time';
import { inZone, isFriday, prayersFor, toHours, usePrayerTimes, type PrayerTimes } from '../../lib/prayer';
import { usePrayerPlace } from '../../lib/prayerLocation';
import { WatchHow } from '../../components/HowTo';
import type { HowToId } from '../../lib/howto';
import { useProfile } from '../../lib/you';
import { DayArc } from './DayArc';
import { PlaceActionsCard } from './PlaceActionsCard';
import { BuddyCard } from './BuddyCard';
import { ExcusedDays } from './ExcusedDays';
import { addDays as addDay, clearLegacyExcused, readLegacyExcused, startExcused } from '../../lib/excused';
import { buddyAction, owedNote, myBuddy, useBuddyNoteForMe } from '../../lib/buddy';
import { dismissPlaceCard, readPlaceState, savePlaceCard, setActionTime, showPlaceCard } from '../../lib/actionTime';
import { useTaskTargets } from '../../lib/actionTarget';
import type { Anchor } from '../../lib/goals';
import s from './Today.module.css';
import { Again, quietLazy } from '../../app/quietLazy';
import { NO_CONNECTION } from '../../lib/wentWrong';
import { useUnreadCount } from '../../lib/inbox';

// Today's size (#27, 23 Dec): the tick sheet opens only after a tap, the bottom part (your week, the install card) sits
// below the first screen, and "I slept off" shows only on a missed day's card. A file that can't come never takes Today
// down (quietLazy): the two parts wait without showing, and are asked for again when the line is back.
/** The space "I slept off" takes, while we ask whether it's there: "Watch how" and the list below don't move from under a finger. */
const SleptOffSpace = ({ variant }: { variant?: 'secondary' | 'soft' }) => <Button variant={variant ?? 'soft'} disabled style={{ visibility: 'hidden' }}>I slept off</Button>;
const SleptOffButton = quietLazy(() => import('../grace/SleptOffButton').then((m) => m.SleptOffButton), SleptOffSpace);
const TodayMore = quietLazy(() => import('./TodayMore').then((m) => m.TodayMore));
// The tick sheet's file is fetched soon after Today opens, so a tap finds it there. If it still can't come, a tap says so.
const TickSheet = quietLazy(() => import('./TickSheet').then((m) => m.TickSheet), ({ title, onNo, failed, again }) =>
  failed ? <Sheet title={title} closeLabel="Close" onClose={onNo}><p role="alert">{NO_CONNECTION}</p><Again again={again} block /></Sheet> : null);

/** The share cards' own code comes when one is asked for, not with every opening of Today. */
const shareCards = () => import('../../lib/shareCard');
/** So does the sheet for an action's time, when its time is tapped (openTime). */
const timeSheet = () => import('../../components/ActionTimeSheet');
/** Only for someone with no city yet: the link under it works without it. */
const UseMyLocation = lazy(() => import('../../components/UseMyLocation').then((m) => ({ default: m.UseMyLocation }), () => ({ default: (() => null) as unknown as typeof import('../../components/UseMyLocation').UseMyLocation })));
const ActionTimeSheet = lazy(() => timeSheet().then((m) => ({ default: m.ActionTimeSheet })));
/** A new belt opens this by itself. If its file can't be loaded, Today carries on without it and it opens next time. */
const BeltSheet = lazy(() => import('./BeltSheet').then((m) => ({ default: m.BeltSheet }), () => ({ default: (() => null) as unknown as typeof import('./BeltSheet').BeltSheet })));

/**
 * Today (07 C1, C2; canvas "Today (chosen)"): the day as an arc with the percentage, streak, XP
 * and belt; the one card; quick actions; today's actions to tick; the Buddy Family. Ticks go to a
 * durable queue first (lib/ticks), so the ring moves at once and a tick survives a refresh or a
 * lost connection. The database is the referee for the lock (D-03).
 */

const fmt = (n: number) => n.toLocaleString('en-GB');
/** "Tue 22 Dec": the one way Today writes a date. */
const dayTitle = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)).replace(',', '');
/** The time column: "5:00pm", "After Fajr", "Any time". A built-in prayer has none until prayer times are set. */
const whenOf = (t: DayTask, prayers: PrayerHours | null) => {
  const when = taskWhen(t, prayers);
  if (when === 'Salah') return '';
  if (when === 'Day') return 'Any time';
  return !t.builtin && t.anchor.startsWith('after_') ? `After ${when}` : when;
};
/** What a row is called, and the smaller words that go with it. */
const nameOf = (t: DayTask, remember: boolean): { title: string; note?: string } => {
  if (t.builtin && remember) return { title: 'Remember Allaah', note: `${t.title} time` };
  return t.title === "Jumu'ah or Dhuhr" ? { title: "Jumu'ah", note: 'or Dhuhr' } : { title: t.title };
};
/** P-09: "10 pages" under "Read 10 pages" says it twice. */
const newTarget = (title: string, target?: string) => (target && title.toLowerCase().includes(target.toLowerCase()) ? undefined : target);
/** 1.55 hours is "1h 33m". */
const countdown = (hours: number) => {
  const mins = Math.max(1, Math.round(hours * 60));
  return `${mins >= 60 ? `${Math.floor(mins / 60)}h ` : ''}${mins % 60 || mins < 60 ? `${mins % 60}m` : ''}`.trim();
};
const monthName = (day: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

const LATER_KEY = 'wmt.card-later';
function laterIds(day: string): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LATER_KEY) ?? 'null') as { day: string; ids: string[] } | null;
    return saved?.day === day ? saved.ids : [];
  } catch {
    return [];
  }
}
function hideForToday(day: string, id: string) {
  try {
    window.localStorage.setItem(LATER_KEY, JSON.stringify({ day, ids: [...laterIds(day), id] }));
  } catch {
    // Storage blocked: the card hides until the page reloads.
  }
}

// Dec-38: the sisters' "Excused days" switch and the first-time line live on this phone only.
const SISTER_LINE = 'Not praying these days? Remember Allaah at this time and tick it.';

const hoursOf = (t: PrayerTimes): PrayerHours => ({
  fajr: toHours(t.fajr), dhuhr: toHours(t.dhuhr), asr: toHours(t.asr), maghrib: toHours(t.maghrib), isha: toHours(t.isha),
});

/** The server's clock, kept moving between reads (the lock is on the server's time). */
function useServerNow(data: MyDay | undefined, fetchedAt: number): number {
  const offset = data ? Date.parse(data.now) - fetchedAt : 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return now + offset;
}

// OVERDUE-UX: the blocked card can have no button (the fee while payments are off).
// HOWTO-VIDEOS: a card can offer a how-to video under its action.
type Card = { id: string; text: string; action?: { label: string; to?: string; onClick?: () => void }; see?: string | undefined; howto?: HowToId };

export function Component() {
  const unread = useUnreadCount();
  const auth = useAuth();
  const space = useSpace();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const query = useMyDay(space.id, userId);
  const mustRule = useMustRule(space.id);
  // G-04: the reached belt (never lower) and a promotion to celebrate.
  const myBelt = useMyBelt(space.id, userId);
  // TODAY-FAST: what isn't needed to tick waits until the list has been painted.
  const later = useAfterPaint(Boolean(query.data));
  // The tick sheet's code comes now, not at the tap: a line that dropped in between would take Today down with it.
  useEffect(() => { if (later) void TickSheet.load().catch(() => undefined); }, [later]);
  const missItems = useMyMissItems(space.id, userId, later);
  // OVERDUE-UX: what the server says is blocking the tick, for this Space.
  const overdue = useMyOverdue(space.id, userId);
  // The voucher only matters when a missed day of her own is open.
  const ownMissed = Boolean(overdue.data?.some((o) => o.kind === 'reflection_note' || o.kind === 'donation')
    || missItems.data?.some((i) => i.status === 'open' && i.member_id === userId));
  const sleptOff = useSleptOff(space.id, userId, ownMissed);
  const onboarding = useOnboarding(space.id, userId);
  // G-13: around the month's end, its review (read only in that window).
  const reviewMonth = query.data ? reviewMonthFor(query.data.day) : null;
  const monthRecap = useMonthRecap(space.id, userId, later ? reviewMonth : null);
  // PAY-04: a renewal that didn't go through (grace, then ticking blocked; DEC-20, DEC-21).
  const { data: membership, read: membershipRead } = useMembershipNowRead(space.id, userId, later);
  const familyLive = useFamilySpace(space.id, userId, later);
  // MY-BUDDY: the primary buddy (kind 'buddy' only) and a voice note they sent me to listen to.
  const buddy = myBuddy(query.data?.family);
  const noteForMe = useBuddyNoteForMe(space.id, userId, later ? (buddy?.userId ?? null) : null, query.data?.day);
  const profile = useProfile(userId);
  const sister = profile.data?.gender === 'sister';
  // EXCUSED-2: excused days live on her account now, with the day she's back (my_day says).
  const excused = Boolean(query.data?.excused);
  const refreshDay = () => void queryClient.invalidateQueries({ queryKey: myDayKey(space.id, userId ?? 'none') });
  // The old per-phone switch moves to the account on her first open: a 7-day period, then it's gone.
  useEffect(() => {
    const day = query.data?.day;
    if (!sister || !day || !readLegacyExcused()) return;
    clearLegacyExcused();
    if (!query.data?.excused) void startExcused(addDay(day, 7)).then(refreshDay, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sister, query.data?.day]);
  // G-17: the member's prayer times for the day, when they've set a city. SALAH-LOC: or chosen "Use my location".
  const place = usePrayerPlace(profile.data, userId);
  const prayerTimes = usePrayerTimes(place, query.data?.day ?? null);
  // G-17 (audit, 6 Dec): on the member's own clock, which the arc uses.
  const pt = prayerTimes.data && query.data ? inZone(prayerTimes.data, query.data.time_zone) : prayerTimes.data;
  const zoneMismatch = prayerTimes.data?.tz && query.data && prayerTimes.data.tz !== query.data.time_zone ? prayerTimes.data.tz : null;
  const prayers = pt ? hoursOf(pt) : null;
  // D-16: a day with no actions previews tomorrow (its actions with times, a welcome on the first day).
  const emptyDay = Boolean(query.data && query.data.tasks.length === 0 && !query.data.day_off);
  // The day has closed with a result: what it gave, and when tomorrow starts.
  const closedAs = ['perfect', 'met', 'missed'].includes(query.data?.result?.status ?? '') ? query.data?.result : null;
  const tomorrow = useMyTomorrow(space.id, userId, emptyDay || Boolean(closedAs));
  const tmr = emptyDay || closedAs ? tomorrow.data : undefined;
  const tmrRaw = usePrayerTimes(place, tmr?.day ?? null).data;
  const tmrTimes = tmrRaw && query.data ? inZone(tmrRaw, query.data.time_zone) : tmrRaw;
  const tmrPrayers = tmrTimes ? hoursOf(tmrTimes) : null;
  const data = query.data;
  const now = useServerNow(data, query.dataUpdatedAt || Date.now());
  // Evening close (C4): only from 8pm does Today ask whether she has closed the day.
  const evening = Boolean(data) && hoursIn(data!.time_zone, new Date(now), data!.day) >= 20;
  const closedToday = useClosedToday(space.id, userId, data?.day ?? null, evening);
  const [, setVersion] = useState(0);
  // What's done folds into one line; tomorrow's plan shows its first four.
  const [showDone, setShowDone] = useState(false);
  const [wholePlan, setWholePlan] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const { share, sheet: cardSheet } = useShareCard();
  // D-17 (Dec-39): the action waiting for "Yes" before it's ticked or unticked.
  const [confirm, setConfirm] = useState<{ id: string; done: boolean; day: string } | null>(null);
  // PLACE-ACTIONS: the action whose "When do you usually do this?" sheet is open, and the card's local state.
  const [timeFor, setTimeFor] = useState<string | null>(null);
  const [, setPlaceVersion] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  /** The unsent ticks on the screen now: action, and the day it's for. */
  const shownPending = useRef(new Map<string, string>());
  const refresh = useCallback(() => {
    if (!userId) return;
    void queryClient.invalidateQueries({ queryKey: myDayKey(space.id, userId) });
    void queryClient.invalidateQueries({ queryKey: myBeltKey(space.id, userId) });
    void queryClient.invalidateQueries({ queryKey: overdueKey(space.id, userId) });
  }, [queryClient, space.id, userId]);

  // G-03 rapid taps: once the server has the tick it leaves the queue. Keep it on the screen until the
  // next day read, and stop a read that started before it, which would bring the old copy back.
  const keepShown = useCallback(async (sent: PendingTick) => {
    const key = myDayKey(space.id, userId ?? 'none');
    await queryClient.cancelQueries({ queryKey: key });
    const mark = (t: DayTask) => (t.id === sent.taskId ? { ...t, done: sent.done } : t);
    queryClient.setQueryData<MyDay>(key, (d) =>
      d && d.day === sent.day ? { ...d, tasks: d.tasks.map(mark), bonus: d.bonus?.map(mark) } : d,
    );
  }, [queryClient, space.id, userId]);

  const flushing = useRef(0);
  const flush = useCallback(async () => {
    if (!userId) return;
    flushing.current += 1;
    // TWO-TABS: ticks shown here that another copy of the app has taken off the list since. If the phone had this copy
    // asleep, it may not have been told.
    const goneElsewhere = [...shownPending.current].some(([id, day]) => !pendingFor(userId, day).has(id));
    const result = await flushTicks(userId, Date.now(), keepShown).finally(() => { flushing.current -= 1; });
    if (result.refused.length) {
      // MT-05: the Space was paused while this was open. Reading it again brings the paused page up.
      const paused = result.refused.some((r) => r.reason === 'space_paused');
      if (paused) void queryClient.invalidateQueries({ queryKey: ['my-spaces'] });
      const blockedTick = !paused && result.refused.some((r) => r.reason === 'ticking_blocked');
      // OVERDUE-UX: name what refused it, read afresh by the server's own rule.
      let owed: Awaited<ReturnType<typeof fetchOverdue>> = [];
      if (blockedTick) {
        try {
          owed = await queryClient.fetchQuery({ queryKey: overdueKey(space.id, userId), queryFn: () => fetchOverdue(space.id), staleTime: 0 });
        } catch {
          // The general words below still say why.
        }
      }
      setNotice(
        paused
          ? "A tick wasn't saved: that group is paused, and days don't count while it is."
          : blockedTick
          ? blockedNotice(owed)
          : result.refused.some((r) => r.reason === 'day_locked')
            ? "A tick wasn't saved: that day had already locked."
            : "A tick wasn't saved: that action isn't on that day any more.",
      );
    }
    if (result.sent || result.refused.length || goneElsewhere) refresh();
    // TICK-STORAGE: also when nothing was sent, so "Not saved" goes once the phone has room to store it.
    setVersion((v) => v + 1);
  }, [keepShown, queryClient, refresh, space.id, userId]);

  // TWO-TABS: another copy of the app sent a tick, or has a new one. Without this Today fell back to its old copy
  // ("0 of 8 done") for up to a minute.
  useEffect(() => {
    if (!userId) return undefined;
    return onTicksElsewhere(userId, (gone) => {
      void (async () => {
        for (const tick of gone.sort((a, b) => a.tickedAt.localeCompare(b.tickedAt))) await keepShown(tick);
        if (gone.length) refresh();
        setVersion((v) => v + 1);
      })();
    });
  }, [keepShown, refresh, userId]);

  // Send waiting ticks now, when the connection comes back and when the app is opened again.
  useEffect(() => {
    void flush();
    const onVisible = () => document.visibilityState === 'visible' && void flush();
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [flush]);

  // TICK-RETRY: a tick whose sending failed while the app stayed open is tried again each time the day has been read
  // (every minute): that read got through, so this may too. Nothing is sent when nothing waits.
  const dayReadAt = query.dataUpdatedAt;
  useEffect(() => {
    if (dayReadAt && userId && !flushing.current && anyWaiting(userId)) void flush();
  }, [dayReadAt, flush, userId]);

  useEffect(() => {
    if (data) setHidden(laterIds(data.day));
  }, [data]);

  const lockAt = data ? Date.parse(data.lock_at) : Infinity;
  const locked = now >= lockAt;
  // Once the lock passes, read again so the result (and later the next day) arrives.
  useEffect(() => {
    if (!data || locked) return;
    const wait = lockAt - now + 2_000;
    if (wait > 0 && wait < 2 ** 31 - 1) {
      const id = window.setTimeout(refresh, wait);
      return () => window.clearTimeout(id);
    }
  }, [data, locked, lockAt, now, refresh]);

  const pending = data && userId ? pendingFor(userId, data.day) : new Map<string, boolean>();
  useEffect(() => {
    shownPending.current = new Map([...pending.keys()].map((id) => [id, data?.day ?? '']));
  });
  // TICK-STORAGE: taps the phone couldn't store, until the server has them. Meanwhile the app doesn't reload itself
  // for an update: that would lose them.
  const unsaved = data && userId ? unsavedFor(userId, data.day) : new Set<string>();
  const holdReload = unsaved.size > 0;
  useEffect(() => (holdReload ? holdUpdates() : undefined), [holdReload]);
  // Unsent ticks win over the server's copy; read fresh on every render (a tick bumps the version).
  const tasks = (data?.tasks ?? [])
    .map((t) => ({ ...t, done: pending.get(t.id) ?? t.done }))
    .sort((a, b) => {
      // Comeback mode's focus actions first (D-06), then by time (prayer times when set, G-17).
      const fa = data?.focus?.includes(a.id) ? 0 : 1;
      const fb = data?.focus?.includes(b.id) ? 0 : 1;
      return fa - fb || taskHour(a, prayers) - taskHour(b, prayers) || a.title.localeCompare(b.title);
    });
  // PLACE-ACTIONS: moved members' actions all came across as "Any time"; 3 or more get the one-time card.
  const anyTime = tasks.filter((t) => t.anchor === 'any_time' && !t.builtin);
  // GOAL-REF: each action's daily target, under its name.
  const targets = useTaskTargets(tasks.filter((t) => !t.builtin).map((t) => t.id));
  const placeOpen = Boolean(data && userId) && showPlaceCard(readPlaceState(userId ?? ''), data?.day ?? '', anyTime.length);
  async function saveTime(taskId: string, anchor: Anchor, atTime: string | null) {
    await setActionTime(taskId, anchor, atTime);
    refresh();
  }
  async function savePlaces(choices: Array<{ id: string; anchor: Anchor }>) {
    for (const c of choices) if (c.anchor !== 'any_time') await setActionTime(c.id, c.anchor);
    if (userId) savePlaceCard(userId);
    setPlaceVersion((v) => v + 1);
    refresh();
  }
  // D-19: Taraweeh on a Ramadan night: ticked like an action, never in done, total or the %.
  // Dec-43 (audit, 6 Dec): it appears after Isha (its time, or 8pm until prayer times are set), not all day.
  const afterIsha = Boolean(data) && hoursIn(data!.time_zone, new Date(now), data!.day) >= (prayers ? prayers.isha : 20);
  const bonus = afterIsha ? (data?.bonus ?? []).map((t) => ({ ...t, done: pending.get(t.id) ?? t.done })) : [];

  // An empty day waits for tomorrow's plan too, so the welcome doesn't push the page down when it arrives.
  if (!data || (emptyDay && tomorrow.isLoading && tomorrow.failureCount === 0)) {
    return (
      <>
        <TabHeader title="Today" unread={unread} initials={initials(profile.data?.first_name ?? null)} />
        <div className={s.body} data-tablet="" data-laptop="">
          {notLoaded(query) ? (
            <LoadError what="your day" reads={[query]} />
          ) : (
            <ScreenSkeleton label="Loading your day" />
          )}
        </div>
      </>
    );
  }

  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  // F-16 review: an open MUST fails the day (engine rule), so the screen must not call it on track.
  const mustLeft = tasks.filter((t) => t.must && !t.done).length;
  const sc = score(done, total, data.standard_pct, mustLeft, mustRule.data ?? true);
  const mustOnly = sc.mustOpen && sc.need === 0;
  const xpNow = liveXp(data.stats.xp, { closed: Boolean(data.result), dayOff: Boolean(data.day_off), perfect: sc.perfect, met: sc.met });
  const mustWords = mustLeft === 1 ? 'action' : 'actions';
  const lockLabel = clockIn(data.time_zone, new Date(lockAt));
  const minsLeft = Math.max(1, Math.floor((lockAt - now) / 60_000));
  const belt = shownBelt(liveXp(data.stats.xp, { closed: Boolean(data.result), dayOff: Boolean(data.day_off), perfect: sc.perfect, met: sc.met }), myBelt.data?.belt);
  // RULES-FIRST: no first day yet, so nothing of tomorrow's is shown or counted, and nothing closes.
  const noFirstDay = Boolean(data.rules_first) && total === 0;
  const preview =
    total === 0 && !noFirstDay && tmr && tmr.tasks.length > 0
      ? [...tmr.tasks].sort((a, b) => taskHour(a, tmrPrayers) - taskHour(b, tmrPrayers) || a.title.localeCompare(b.title))
      : null;
  const previewSalah = Boolean(preview?.some((t) => t.builtin));
  const openTime = (id: string) => void timeSheet().then(() => setTimeFor(id), () => setNotice("We couldn't open that. Check your connection and try again."));
  const showPlan = () => {
    setWholePlan(true);
    listRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    listRef.current?.focus({ preventScroll: true });
  };

  function tick(taskId: string, isDone: boolean, asked: string) {
    if (!userId || !data) return;
    // The question can stay open while the day closes, or the next one begins: say so, and never tick the new day.
    if (locked || asked !== data.day) {
      setNotice("A tick wasn't saved: that day had already locked.");
      // From a row far down, the words are above the screen.
      window.requestAnimationFrame(() => noticeRef.current?.scrollIntoView?.({ block: 'center' }));
      return;
    }
    if (blocked) return;
    setNotice(null);
    queueTick({ userId, taskId, day: data.day, done: !isDone, spaceId: space.id });
    setVersion((v) => v + 1);
    void flush();
  }

  const missedUnread = notLoaded(missItems); // the server's overdue list has this to fall back on
  const isWas = `${done} of ${total} done`;
  let subline: string;
  // FIRST-NIGHT (#27, 22 Dec): a day with no actions has no result to wait for. After the lock it reads as before it,
  // so someone who joins at 11:20pm sees tomorrow's plan, not "Your result comes in a few minutes". DAY-ONE: the same once
  // the day has closed, moments after the lock: its result is only that there was nothing to do (no_tasks).
  const nothingToCount = total === 0 && !closedAs;
  const dayOff = locked ? data.result?.status : data.day_off;
  if (dayOff === 'leave') subline = locked ? 'A leave day. Your streak is safe.' : 'A leave day. Nothing counts today; your streak is safe.';
  else if (dayOff === 'free') subline = locked ? 'A free day for everyone.' : 'A free day for everyone. Nothing counts today.';
  else if (dayOff === 'paused') subline = "You're paused. Nothing counts until your pause ends.";
  else if (locked && !nothingToCount) {
    subline = closedAs ? `${isWas} · ${closedAs.status === 'missed' ? 'missed' : closedAs.status === 'perfect' ? 'perfect day' : 'on track'}` : `${isWas} · your result comes in a few minutes`;
  } else if (noFirstDay) subline = 'Nothing counts yet.';
  else if (total === 0) {
    subline = preview
      ? tmrTimes ? 'Fajr tomorrow' : `action${preview.length === 1 ? '' : 's'} tomorrow`
      : data.has_goals
        ? 'Your actions start tomorrow.'
        : 'No actions today yet.';
  } else if (sc.perfect || sc.met) subline = `${isWas} · ${sc.perfect ? 'perfect day' : 'on track'}`;
  else if (mustOnly) subline = `${isWas} · ${mustLeft} ${mustLeft === 1 ? 'MUST' : 'MUSTs'} left`;
  else subline = `${isWas} · ${sc.need} more for ${data.standard_pct}%`;

  // The one card (C2): the highest-priority item wins: blocked ticking and missed-day items (D-05)
  // first, then the lock, the month plan, a first goal. Family and the first-10-days checklist join
  // with D-13 and D-11.
  const cards: Card[] = [];
  // M-14: a voice note my buddy is waiting for is asked for once, on their card, so it's out before the most urgent is
  // picked: my own missed day is never hidden behind it. Overdue, held or to be sent again, it stays a card here.
  const due = missItems.data ?? [];
  const buddyNote = buddy ? owedNote(due, buddy.userId) : null;
  const miss = missCard(due.filter((i) => i !== buddyNote || i.note || i.held || Date.parse(i.due_at) <= now), data.time_zone, now);
  // PAY-04: past the grace, the unpaid fee blocks ticking too (DEC-21).
  const sub = membership?.subscription;
  const feeDue = Boolean(sub && (sub.status === 'past_due' || sub.status === 'blocked'));
  const feeOverdue = Boolean(sub && (sub.status === 'blocked' || (sub.status === 'past_due' && sub.grace_ends_at && Date.parse(sub.grace_ends_at) <= now)));
  // OVERDUE-UX: the server's reading wins; only if it can't be read does Today work it out itself.
  const owed = overdue.data;
  const blocked = owed ? owed.length > 0 : Boolean(miss?.blocked) || feeOverdue;
  const owedCard = owed && owed.length ? overdueCard(owed, data.time_zone, isPaymentsConfigured) : null;
  // MISSED-DAY-PAGE: my own missed day, whole: what I left, what I did and when. Not for a buddy's note or the fee.
  const owedDay = owed?.[0] && (owed[0].kind === 'reflection_note' || owed[0].kind === 'donation') ? owed[0].day : undefined;
  if (owedCard) {
    cards.push({ id: 'overdue', text: owedCard.text, action: owedCard.action ?? undefined, see: owedDay, howto: owed?.[0]?.kind === 'membership_fee' ? undefined : '04-missed-a-day' });
  }
  if (miss) cards.push({ id: `miss:${miss.to}`, text: miss.text, action: { label: miss.label, to: miss.to }, see: miss.see, howto: '04-missed-a-day' });
  // D-21: while this month's voucher is there, the card for my own missed day offers "I slept off".
  const ownMiss = due.find((i) => i.status === 'open' && i.member_id === userId && miss?.to === `/today/item/${i.id}`);
  // OVERDUE-UX: or, when the server names my own overdue day first, that day.
  const ownOwed = owed?.[0] && owed[0].status === 'open' && (owed[0].kind === 'reflection_note' || owed[0].kind === 'donation') ? owed[0] : null;
  const ownDay = ownOwed?.day ?? ownMiss?.day ?? null;
  const sleptOffDay = ownDay && canSleptOff(sleptOff.data, ownDay) ? ownDay : null;
  const sleptOffButton = (variant: 'secondary' | 'soft') => (ownDay && sleptOff.isLoading ? <SleptOffSpace variant={variant} />
    : sleptOffDay && userId && <SleptOffButton spaceId={space.id} userId={userId} day={sleptOffDay} to={`slept-off/${sleptOffDay}`} variant={variant} />);
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: data.time_zone }).format(new Date(iso));
  const fee = membership?.plan ? naira(membership.plan.amount_kobo) : null;
  if (sub && feeDue) {
    const graceOver = feeOverdue;
    const by = sub.grace_ends_at ? shortDate(sub.grace_ends_at) : null;
    // PAY-07: a trial that ended unpaid has never had a paid month.
    const afterTrial = !sub.current_period_end;
    cards.push({
      id: 'fee',
      text: graceOver
        ? afterTrial
          ? 'Ticking is paused until your membership is paid.'
          : 'Ticking is paused until your membership is renewed.'
        : afterTrial
          ? `${sub.under_notice ? `${space.name} isn’t free any more` : 'Your free trial has ended'}. Pay${fee ? ` ${fee}` : ''}${by ? ` by ${by}` : ''} to keep ticking.`
          : sub.refunded_kobo
            ? `Your ${naira(sub.refunded_kobo)} was refunded. To keep ticking, pay${by ? ` by ${by}` : ' now'}.`
          : membership?.card
            ? `Your membership payment didn't go through. Renew${by ? ` by ${by}` : ''} to keep ticking.`
            : // PAY-BETA-3: no saved card, so nothing was tried: it's simply due.
              `Your membership is due. Pay${fee ? ` ${fee}` : ''}${by ? ` by ${by}` : ''} to keep ticking.`,
      action: { label: afterTrial || sub.refunded_kobo ? 'Pay' : 'Renew', to: '/you/membership' },
    });
  }
  // PAY-07 (DEC-20): from day 8 of the trial (its last 3 days), asked to pay.
  // MT-05: here before the Space had a price: told from the start, and again for the last 3 days.
  const lastDays = Boolean(sub?.trial_ends_at && Date.parse(sub.trial_ends_at) - 3 * 86_400_000 <= now);
  if (sub?.status === 'trialing' && sub.trial_ends_at && (lastDays || sub.under_notice) && Date.parse(sub.trial_ends_at) > now) {
    cards.push({
      id: `${lastDays ? 'trial-pay' : 'price-notice'}:${sub.trial_ends_at.slice(0, 10)}`,
      text: sub.under_notice
        ? `${space.name} is free for you until ${shortDate(sub.trial_ends_at)}.${fee ? ` After that it’s ${fee} a month.` : ''} Pay or leave: you’re never charged unless you pay.`
        : `Your free trial ends ${shortDate(sub.trial_ends_at)}. Pay${fee ? ` ${fee}` : ''} to keep going. You keep your free days: your paid month starts when they end.`,
      action: { label: sub.under_notice ? 'Choose' : 'Pay', to: '/you/membership' },
    });
  }
  // D-16: the welcome, on a new member's empty first day, is under the dial. Only a payment comes with it.
  // RULES-FIRST: or, if they put the welcome off before the rules, when Day 1 comes.
  const welcoming = Boolean(data.rules_first || (preview && tmr?.first_day && (!locked || nothingToCount)));
  const withWelcome = welcoming ? cards.length : Infinity;
  if (!locked && total > 0 && minsLeft <= 60 && !sc.perfect) {
    cards.push({
      id: 'lock',
      text: sc.met
        ? `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. ${total - done} more for a perfect day.`
        : mustOnly
          ? `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. Your MUST ${mustWords} ${mustLeft === 1 ? 'is' : 'are'} still open.`
          : `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. ${sc.need} more for ${data.standard_pct}%.`,
      action: { label: 'Show actions', onClick: showPlan },
    });
  }
  // Evening close (C4): from 8pm, until the day is closed or locked.
  if (!locked && total > 0 && evening && closedToday.data === false) {
    cards.push({ id: 'close', text: 'Close your day in 60 seconds.', action: { label: 'Close my day', to: '/today/close' } });
  }
  if (data.plan_month) {
    const m = monthName(data.plan_month);
    cards.push({ id: 'plan', text: `${data.plan_carried ? `Your goals carry on into ${m}. Change or drop them` : `Plan ${m}: keep, change or drop your goals`} by noon ${data.day >= data.plan_month ? 'today' : 'on the 1st'}.`, action: { label: data.plan_carried ? `See my ${m} plan` : `Plan ${m}`, to: '/goals/plan' } });
  }
  if (!data.has_goals && !data.rules_first) {
    cards.push({ id: 'goal', text: `You have no goals for ${monthName(data.day)} yet. Add one: its actions start tomorrow.`, action: { label: 'Add a goal', to: '/goals/new' } });
  }
  // D-13: a family member needs you (quiet for 2 days, no leave).
  const quietOne = (familyLive.data?.members ?? []).find((m) => !m.me && (m.quiet_days ?? 0) >= QUIET_DAYS);
  if (quietOne) {
    cards.push({
      id: `quiet:${quietOne.user_id}`,
      text: `${quietOne.first_name ?? 'Someone in your family'} has been quiet for ${quietOne.quiet_days} days. A nudge can help.`,
      action: { label: 'Open family', to: '/community/family' },
    });
  }
  // G-13: the month review, from the last 3 days until it's saved (the recap is ready within an
  // hour of the last day closing).
  // TEN-DAYS: not in a month someone was here for less than 4 days of: their first day was yesterday.
  if (reviewMonth && monthRecap.data && !monthRecap.data.review && !tooFewDays(monthRecap.data)) {
    const name = monthLabel(reviewMonth).split(' ')[0];
    cards.push({
      id: `month-review:${reviewMonth}`,
      text: monthRecap.data.ready ? `Your ${name} recap is ready. Review the month in 2 minutes.` : `${name} ends soon. Review your month.`,
      action: { label: `Review ${name}`, to: `/goals/review/${reviewMonth}` },
      });
    }
  // CARD-02: something worth sharing, as a card for WhatsApp status.
  // Once the day has closed, only the close says it was perfect: something overdue can make a fully ticked day a missed one.
  if (data.result ? data.result.status === 'perfect' : sc.perfect) {
    cards.push({ id: 'share-perfect', text: 'Perfect day, alhamdulillah. Share it?', action: { label: 'Share', onClick: () => share(async () => (await shareCards()).perfectDayCard(data.day, done || total, { streak: data.stats.streak, xp: data.stats.xp })) } });
  }
  if (STREAK_MILESTONES.includes(data.stats.streak)) {
    cards.push({
      id: `share-streak-${data.stats.streak}`,
      text: `${data.stats.streak} days in a row. Share it?`,
      action: { label: 'Share', onClick: () => share(async () => {
        const { streak, xp, best_streak: best } = data.stats;
        // Twice the streak reaches its first day, with the days off in between.
        return (await shareCards()).streakCard(streak, await (await import('../../lib/cardData')).myDays(space.id, userId, addDay(data.day, -2 * streak - 14), data.day), { xp, best });
      }) },
    });
  }
  // Last: the first-10-days checklist (D-11), until it's done.
  if (onboarding.data !== undefined && !onboarding.data?.completed_at && !data.rules_first) {
    const step = onboarding.data?.step ?? 1;
    const progress = welcomeProgress(onboarding.data);
    cards.push({
      id: 'welcome',
      text: `Finish setting up: ${progress.done} of ${progress.total} steps done. It takes a few minutes.`,
      action: { label: 'Continue', to: `/welcome/${step}` },
    });
  }
  // A blocked card can't be put off: it's the way back to ticking (an overdue item, or the fee).
  const wayBack = (c: Card) => c.id === 'overdue' || c.id.startsWith('miss:') || c.id === 'fee';
  const card = cards.slice(0, withWelcome).find((c) => (blocked && wayBack(c)) || !hidden.includes(c.id));
  const urgent = Boolean(card && blocked && wayBack(card));
  const buddyDue = buddy && buddyAction(buddy, due, noteForMe.data ?? null, data.time_zone, now);
  const isMiss = card?.id.startsWith('miss:');
  const nextStep = card && !urgent && (
    <section className={s.card} aria-label="Next step">
      <p className={s.cardText}>{card.text}</p>
      <div className={s.cardActions}>
        {card.action?.to ? (
          <ButtonLink variant={isMiss ? 'primary' : 'secondary'} to={card.action.to}>{card.action.label}</ButtonLink>
        ) : card.action ? (
          <Button variant="secondary" onClick={card.action.onClick}>{card.action.label}</Button>
        ) : null}
        {card.see && <ButtonLink variant="secondary" to={`missed/${card.see}`}>See what happened</ButtonLink>}
        {isMiss && sleptOffButton('soft')}
        <Button
          variant="soft"
          onClick={() => {
            hideForToday(data.day, card.id);
            setHidden((h) => [...h, card.id]);
          }}
        >
          Later
        </Button>
      </div>
      {card.howto && <WatchHow id={card.howto} />}
    </section>
  );

  const remember = sister && excused;
  // One timeline: what's still open, in the order of the day. A tap that isn't saved yet stays in sight.
  const isOpen = (t: DayTask) => !t.done || unsaved.has(t.id);
  const left = [...tasks, ...bonus].filter(isOpen);
  const finished = [...tasks, ...bonus].filter((t) => !isOpen(t));
  const next = !locked && !blocked && left[0] && !left[0].done && !left[0].bonus ? left[0] : null;
  const nowHour = hoursIn(data.time_zone, new Date(now), data.day);
  const nextHour = next && ((next.builtin && prayers) || next.anchor === 'at_time') ? taskHour(next, prayers) : null;
  const row = (t: DayTask, big = false) => {
    const { title, note } = nameOf(t, remember);
    return (
      <TaskRow
        key={t.id}
        big={big}
        title={title}
        note={note}
        target={t.builtin ? undefined : newTarget(t.title, targets.data?.get(t.id))}
        when={whenOf(t, prayers)}
        done={t.done}
        tags={[...(t.must ? ['MUST'] : []), ...(data.focus?.includes(t.id) ? ['Focus'] : []), ...(t.bonus ? ['Bonus'] : [])]}
        describedBy={t.bonus ? 'bonus-note' : undefined}
        paused={blocked && !locked}
        locked={locked}
        onTick={() => setConfirm({ id: t.id, done: t.done, day: data.day })}
        onRetry={unsaved.has(t.id) ? flush : undefined}
        onMore={t.builtin || t.bonus ? undefined : () => openTime(t.id)}
      />
    );
  };
  // Prayers are named first.
  const doneNames = [...finished.filter((t) => t.builtin), ...finished.filter((t) => !t.builtin)].map((t) => { const n = nameOf(t, remember); return n.note && remember ? n.note : n.title; });
  const plan = tmr && [...tmr.tasks].sort((a, b) => taskHour(a, tmrPrayers) - taskHour(b, tmrPrayers) || a.title.localeCompare(b.title));
  const planRows = (rows: DayTask[]) => (
    <ul className={s.plan} aria-label="Tomorrow's actions">
      {rows.map((t) => {
        const { title, note } = nameOf(t, remember);
        return (
          <li key={t.id} className={s.row}>
            <span className={s.when}>{whenOf(t, tmrPrayers)}</span>
            <span className={s.planTitle}>{title}{t.must && <> <Tag kind="must" /></>}{note && <span className={s.sub}>{note}</span>}</span>
          </li>
        );
      })}
    </ul>
  );
  const tomorrowTitle = `Tomorrow · ${dayTitle(tmr?.day ?? addDay(data.day, 1))}`;
  // 5:35am is a big "5:35" and a small "am".
  const fajr = tmrTimes ? formatHours(toHours(tmrTimes.fajr)) : null;
  const family = data.family;
  // My own % is the one on the dial: live while the day is open, then how it closed.
  const myPct = (theirs: number | null) => (closedAs ? (closedAs.pct ?? theirs) : total > 0 ? sc.pct : theirs);
  // Me, my buddy, then the rest by name: the same order as Community.
  const rank = (m: { me: boolean; buddy: boolean }) => (m.me ? 0 : m.buddy ? 1 : 2);
  const circles = [...(family?.members ?? [])].sort((a, b) => rank(a) - rank(b) || (a.first_name ?? '').localeCompare(b.first_name ?? '')).slice(0, 5);
  // FAMILY-MUST: at 80% or more with a MUST action open isn't on track: that one open makes the day missed.
  const mustOpen = (family?.members ?? []).filter((m) => !m.me && mustLeftWords(m.must_left));
  // Only my buddy has one left, and the buddy card just above already says it. (After a missed day that card says the miss instead.)
  const buddySaysIt = mustOpen.length === 1 && mustOpen[0]!.buddy && !buddyDue?.missed;
  // My own circle follows the same rule (Reviewer, 23 Dec): a MUST still open, or my day closed as missed, isn't on track.
  const myMustLeft = closedAs ? (closedAs.status === 'missed' ? 1 : 0) : (mustRule.data ?? true) ? mustLeft : 0;
  const onTrack = (family?.members ?? []).filter((m) => !mustOpen.includes(m) && !(m.me && myMustLeft) && ((m.me ? myPct(m.pct) : m.pct) ?? -1) >= data.standard_pct).length;
  const arcPrayers = (day: string | undefined, times: PrayerTimes | null | undefined) =>
    times ? prayersFor(day).map((p) => ({ label: p.label, hour: toHours(times[p.key]), time: times[p.key], done: tasks.some((t) => t.builtin === p.key && t.done) })) : [];
  const arcTimes = preview ? tmrPrayers : prayers;
  const allPaused = data.set_aside?.every((t) => t.why === 'paused');
  const asideTitle = allPaused ? 'Paused today' : data.set_aside?.some((t) => t.why === 'paused') ? 'Set aside today' : 'Paused while you’re excused';

  return (
    <>
      <TabHeader
        title="Today"
        groups={<GroupSwitch />}
        unread={unread}
        initials={initials(profile.data?.first_name ?? null)}
        subline={[
          dayTitle(data.day),
          locked && !nothingToCount ? `closed at ${lockLabel}`
            : data.day_off ? { leave: 'Leave day', free: 'Free day', paused: 'Paused' }[data.day_off]
              : remember ? 'Excused day' : isFriday(data.day) ? "Jumu'ah" : null,
        ].filter(Boolean).join(' · ')}
      />
      <div className={s.body} data-tablet="" data-laptop="">
        <section data-sky-end="" data-sky-panel="" ref={skyEnd} className={s.hero} aria-label={total === 0 ? 'Your day' : `Your day, until ticking closes at ${lockLabel}`}>
          <DayArc
            startHour={arcTimes ? Math.min(arcTimes.fajr, 5.5) : 5}
            endHour={hoursIn(data.time_zone, new Date(lockAt), data.day)}
            nowHour={preview ? null : nowHour}
            prayers={preview ? arcPrayers(tmr?.day, tmrTimes) : arcPrayers(data.day, pt)}
            figure={preview ? (fajr?.slice(0, -2) ?? preview.length) : (closedAs?.pct ?? sc.pct)}
            unit={preview ? fajr?.slice(-2) : '%'}
            subline={subline}
            closes={total === 0 ? undefined : lockLabel}
          />
          {/* G-17 (audit, 6 Dec): never silently without prayer times. */}
          {place && prayerTimes.isError && (
            <p className={s.zoneNote} role="status">Prayer times couldn&apos;t load. They&apos;ll show when you&apos;re back online.</p>
          )}
          {prayerTimes.data?.stale && (
            <p className={s.zoneNote} role="status">Prayer times from {prayerTimes.data.day}: today&apos;s couldn&apos;t load.</p>
          )}
          {zoneMismatch && (
            <p className={s.zoneNote} role="note">
              Your prayer {place?.lat !== undefined ? 'location' : 'city'} is on {zoneMismatch.replace(/_/g, ' ')} time; your day runs on {data.time_zone.replace(/_/g, ' ')}.{' '}
              <Link to="/you/settings">Change your time zone</Link> if you live there.
            </p>
          )}
          {data.rules_first ? (
            <div className={s.welcome}>
              <p className={s.welcomeText}>Your first day starts the day after you accept the rules. Until then, nothing counts against you.</p>
              <ButtonLink block to={`/welcome/${onboarding.data?.step ?? 1}`}>Finish setting up</ButtonLink>
            </div>
          ) : welcoming && preview ? (
            <div className={s.welcome}>
              <h2 className={s.welcomeTitle}>Welcome{profile.data?.first_name ? `, ${profile.data.first_name}` : ''}. You start tomorrow.</h2>
              <p className={s.welcomeText}>{preview.length} action{preview.length === 1 ? ' is' : 's are'} waiting. Nothing to tick today.</p>
              {/* They put the last steps off after accepting the rules: the card further down waits behind this box. */}
              {onboarding.data && !onboarding.data.completed_at && <ButtonLink block to={`/welcome/${onboarding.data.step}`}>Finish setting up</ButtonLink>}
              <Button block variant={onboarding.data && !onboarding.data.completed_at ? 'secondary' : 'primary'} onClick={showPlan}>See tomorrow&apos;s plan</Button>
              <WatchHow id="02-today" label="Watch how a day works (48s)" className={s.watch} />
            </div>
          ) : (
            <p className={s.stats}>
              <span><b>{data.stats.streak}</b> day{data.stats.streak === 1 ? '' : 's'} in a row</span>
              <span><b>{fmt(xpNow)}</b> XP</span>
              <span><span className={s.beltDot} style={{ background: belt.color }} aria-hidden="true" />{belt.name} belt</span>
            </p>
          )}
        </section>

        {/* On a tablet or a laptop this is the second column. */}
        <div className={s.side}>
        {notice && <p ref={noticeRef} className={s.notice} role="alert">{notice}</p>}

        {/* B-01: a deadline or the fee can't go unsaid because its read failed. Not "nothing owed": we don't know. */}
        {(missedUnread || notLoaded(membershipRead)) && (
          <LoadError strip
            what={missedUnread && notLoaded(membershipRead) ? 'your missed days or membership fee' : missedUnread ? 'your missed days' : 'your membership fee'}
            reads={[missItems, membershipRead]} />
        )}

        {/* UI audit finding 1: the way back to ticking, as one slim alert right above the list. */}
        {card && urgent && (
          <section className={s.alert} aria-label="Ticking is paused">
            <p className={s.alertText}>{card.text}</p>
            {card.action && <ButtonLink to={card.action.to ?? '/today'}>{card.action.label}</ButtonLink>}
            {card.see && <ButtonLink variant="secondary" to={`missed/${card.see}`}>See what happened</ButtonLink>}
            {(card.id.startsWith('miss:') || card.id === 'overdue') && sleptOffButton('secondary')}
            {card.howto && <WatchHow id={card.howto} />}
          </section>
        )}

        <div className={s.list} ref={listRef} tabIndex={-1}>
          {/* EXCUSED-2: while it runs, right under the dial, with the way to end it. */}
          {sister && excused && <ExcusedDays state={data.excused ?? null} today={data.day} onChanged={refreshDay} />}

          {closedAs && total > 0 ? (
            <section className={`${s.box} ${s.pad}`} aria-label="How today closed">
              <h2 className={s.label}>{closedAs.status === 'missed' ? 'Today didn’t count' : closedAs.status === 'perfect' ? 'Perfect day' : 'Today counted'}</h2>
              <p className={s.closedTitle}>
                {closedAs.status === 'missed' ? missedLine(closedAs, data.standard_pct) : `Day ${data.stats.streak} in a row, alhamdulillah`}
              </p>
              {closedAs.status !== 'missed' && (
                <p className={s.closedText}>
                  {closedAs.status === 'perfect' ? '+20 XP and +3 coins.' : '+10 XP and +1 coin.'} You now have {fmt(data.stats.coins)} coin{data.stats.coins === 1 ? '' : 's'}.
                </p>
              )}
              {done < total && (
                <dl className={s.notDone}>
                  <dt>Not done</dt>
                  <dd>{tasks.filter((t) => !t.done).map((t) => <span key={t.id}>{nameOf(t, remember).note && remember ? nameOf(t, remember).note : t.title}</span>)}</dd>
                </dl>
              )}
            </section>
          ) : null}

          {preview ? (
            // D-16: tomorrow's plan on an empty day; nothing to tick until tomorrow.
            <section className={s.box} aria-labelledby="tomorrow-title">
              <h2 id="tomorrow-title" className={`${s.label} ${s.planHead}`}>{tomorrowTitle}</h2>
              {planRows(wholePlan ? preview : preview.slice(0, 4))}
              {!wholePlan && preview.length > 4 && (
                <button type="button" className={s.seeAll} onClick={() => setWholePlan(true)}>See all {preview.length}<Chevron /></button>
              )}
              {/* SALAH-LOC: a gentle prompt, only with no city or location set. */}
              {previewSalah && !place && (
                <div className={s.locationPrompt}>
                  <p className={s.locationPromptText}>See prayer times on your day</p>
                  {userId && <Suspense fallback={<div className={s.locationWait} />}><UseMyLocation userId={userId} method={profile.data?.prayer_method ?? 3} day={data.day} /></Suspense>}
                  <Link to="/you/settings" className={s.cityPrompt}>Or add your city<Chevron /></Link>
                </div>
              )}
            </section>
          ) : closedAs && total > 0 ? (
            <section className={`${s.box} ${s.pad}`} aria-label="Tomorrow">
              <h2 className={s.label}>{tomorrowTitle}</h2>
              <p className={s.tomorrowAt}>
                {fajr && <span className={s.tomorrowTime}>{fajr.slice(0, -2)}<small>{fajr.slice(-2)}</small></span>}
                <span>{plan ? `${fajr ? 'Fajr · ' : ''}${plan.length} action${plan.length === 1 ? '' : 's'}` : '\u00a0'}</span>
              </p>
              <Button block aria-expanded={wholePlan} onClick={() => setWholePlan((v) => !v)}>{wholePlan ? 'Hide' : 'See'} tomorrow&apos;s plan</Button>
              {wholePlan && plan && planRows(plan)}
            </section>
          ) : (
            <>
              {finished.length > 0 && (
                <div className={s.box}>
                  <button type="button" ref={doneRef} className={s.doneLine} aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                    <Tick className={s.doneMark} />
                    <span className={s.doneText}>
                      <b>{finished.length} done</b> · {doneNames.length > 3 ? `${doneNames.slice(0, 2).join(', ')} and ${doneNames.length - 2} more` : doneNames.join(', ')}
                    </span>
                    <span className={s.doneShow}>{showDone ? 'Hide' : 'Show'}<Chevron down={!showDone} up={showDone} /></span>
                  </button>
                  {showDone && <div className={s.doneRows}>{finished.map((t) => row(t))}</div>}
                </div>
              )}
              {next && (
                <section className={`${s.box} ${s.next}`} aria-label="Next">
                  <h2 className={s.label}>{nextHour === null ? 'Next' : nextHour < nowHour ? 'Earlier today' : `Next · in ${countdown(nextHour - nowHour)}`}</h2>
                  {row(next, true)}
                </section>
              )}
              {placeOpen && userId && (
                <PlaceActionsCard
                  actions={anyTime.map((t) => ({ id: t.id, title: t.title }))}
                  onSave={savePlaces}
                  onNotNow={() => {
                    dismissPlaceCard(userId, data.day);
                    setPlaceVersion((v) => v + 1);
                  }}
                />
              )}
              <section className={s.box} aria-label="Today's actions">
                {!locked && profile.data && !place && tasks.some((t) => t.builtin) && (
                  <Link to="/you/settings" className={`${s.row} ${s.closeRow}`}><span className={s.planTitle}>Set your city to see prayer times</span><Chevron /></Link>
                )}
                {total === 0 && (
                  <p className={s.empty}>{noFirstDay ? 'Your actions show here from your first day.' : data.has_goals ? 'Nothing counts against you today.' : 'Add a goal and its daily actions show here.'}</p>
                )}
                {left.filter((t) => t !== next).map((t) => row(t))}
                {bonus.length > 0 && <p id="bonus-note" className={s.foot}>Taraweeh is a Ramadan bonus. It doesn&apos;t count toward your day.</p>}
                {!locked && total > 0 && (
                  <Link to="/today/close" className={`${s.row} ${s.closeRow}`}>
                    <span className={s.when}>Evening</span>
                    <span className={s.planTitle}>Close your day<span className={s.sub}>{closedToday.data ? 'Done for today' : 'Three short questions'}</span></span>
                    <Chevron />
                  </Link>
                )}
                {/* Dec-38, N-32: one line for sisters. What ticking means on those days is in the (i) below. */}
                {sister && !excused && !noFirstDay && <div className={s.foot}><ExcusedDays state={null} today={data.day} onChanged={refreshDay} /></div>}
                {total > 0 && (
                  <div className={s.foot}>
                    <Lock />
                    <span className={s.footText}>
                      {locked ? `Ticking closed at ${lockLabel}`
                        : blocked ? `Ticking is paused until your ${(owed ? owed[0]?.kind === 'membership_fee' : feeOverdue && !miss?.blocked) ? 'membership is renewed' : 'overdue item is done'}`
                          : minsLeft <= 60 ? `Ticking closes in ${minsLeft} min` : `Ticking closes at ${lockLabel}`}
                    </span>
                    {tasks.some((t) => t.builtin) && (
                      <HelpButton about="the five prayers">
                        They&apos;re on Today for everyone, at your city&apos;s prayer times (set your city in Settings). Tick each one when you&apos;ve prayed;
                        they count toward your day like any action. To make one MUST, use Settings.
                        {sister ? ` ${SISTER_LINE}` : ''}
                        {/* P-07: the word on the list, explained where the list is. */}
                        {tasks.some((t) => t.must) && ' Missing an action marked MUST means the day counts as missed.'}
                      </HelpButton>
                    )}
                  </div>
                )}
              </section>
            </>
          )}

          {/* EXCUSED-2, PAUSE-REQUEST: actions set aside today: greyed, not ticked, not in the day's total. */}
          {!closedAs && (data.set_aside?.length ?? 0) > 0 && (
            <section aria-label={asideTitle}>
              <h2 className={`${s.label} ${s.asideHead}`}>{asideTitle} · {data.set_aside!.length}</h2>
              <div className={s.box}>
                <ul className={s.plan}>
                  {data.set_aside!.map((t) => (
                    <li key={t.id} className={`${s.row} ${s.aside}`}>
                      <span className={s.when}>{whenOf({ ...t, done: false }, prayers)}</span>
                      <span className={s.planTitle}>{t.title}</span>
                      <span className={s.asideTag}>Paused</span>
                    </li>
                  ))}
                </ul>
                <p className={s.foot}>
                  {allPaused ? 'An admin approved this pause. These don’t count today.' : 'These don’t count today. They come back when your excused days end.'}
                </p>
              </div>
            </section>
          )}
        </div>

        {/* The one card that can wait: a missed day, a fee, a review. */}
        {nextStep}
        </div>

        {!family && tmr?.first_day ? (
          <section className={`${s.box} ${s.pad} ${s.soon}`} aria-label="Your buddy and family">
            <span className={s.soonIcon} aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M5 20a7 7 0 0 1 14 0" /></svg>
            </span>
            <div>
              <p className={s.soonTitle}>Your buddy and family</p>
              <p className={s.closedText}>You&apos;ll be placed within 24 hours. We&apos;ll tell you when they&apos;re ready.</p>
            </div>
          </section>
        ) : (
          // MY-BUDDY: who their buddy is and what's due.
          <BuddyCard buddy={buddy} standard={data.standard_pct} today={data.day} action={buddyDue}
            asked={Boolean(urgent && card?.action?.to && card.action.to === buddyDue?.to)} />
        )}

        {family && (
          <Link to="/community/family" className={s.family}>
            <span className={s.familyHead}>
              <span className={s.label}>{familyTitle(family.name)} · {onTrack} of {family.members.length} on track</span>{' '}
              <span className={s.familyOpen}>Open family</span>
            </span>
            {/* FAMILY-MUST: who is at 80% or more with a MUST action still open. */}
            {mustOpen.length > 0 && !buddySaysIt && (
              <span className={s.familyMust}>
                {mustOpen.length === 1
                  ? `${mustOpen[0]!.first_name ?? 'One member'}: ${mustLeftWords(mustOpen[0]!.must_left)}`
                  : `${mustOpen.length} have a MUST left`}
              </span>
            )}
            <span className={s.circles}>
              {circles.map((m) => {
                const pct = m.me ? myPct(m.pct) : m.pct;
                const status = storyStatus({
                  pct,
                  target: data.standard_pct,
                  quietDays: m.me ? 0 : familyLive.data?.members.find((x) => x.user_id === m.user_id)?.quiet_days,
                  quietAfter: QUIET_DAYS,
                  mustLeft: m.me ? myMustLeft : m.must_left,
                });
                return (
                  <StoryCircle key={m.user_id} size="sm" me={m.me} name={m.me ? 'You' : (m.first_name ?? 'Member')} face={initials(m.first_name)}
                    status={status} word={status === 'quiet' ? undefined : pct === null ? 'No ticks' : `${pct}%`} />
                );
              })}
            </span>
          </Link>
        )}

        {later && <Suspense fallback={null}><TodayMore spaceId={space.id} userId={userId ?? undefined} /></Suspense>}

        {confirm &&
          (() => {
            const t = tasks.find((x) => x.id === confirm.id) ?? bonus.find((x) => x.id === confirm.id);
            if (!t) return null;
            return (
              <Suspense fallback={null}>
              <TickSheet
                mode={confirm.done ? 'untick' : 'tick'}
                title={t.title}
                excusedPrayer={t.builtin && remember ? t.title : null}
                onYes={() => {
                  // Confirm first, then queue (the offline queue is unchanged); the ring moves only now.
                  setConfirm(null);
                  tick(t.id, confirm.done, confirm.day);
                  // The row has moved, into the done line or out of it, so the keyboard goes there with it.
                  window.requestAnimationFrame(() => {
                    if (document.activeElement === document.body) (doneRef.current ?? listRef.current)?.focus({ preventScroll: true });
                  });
                }}
                onNo={() => setConfirm(null)}
              />
              </Suspense>
            );
          })()}

        {timeFor &&
          (() => {
            const t = tasks.find((x) => x.id === timeFor);
            if (!t) return null;
            return (
              <Suspense fallback={null}><ActionTimeSheet
                title={t.title}
                anchor={t.anchor}
                atTime={t.at_time}
                onSave={(anchor, atTime) => saveTime(t.id, anchor, atTime)}
                onClose={() => setTimeFor(null)}
              /></Suspense>
            );
          })()}

        {/* One sheet at a time: a promotion waits while a tick is being confirmed. */}
        {myBelt.data?.unseen && !confirm && !timeFor && (
          <Suspense fallback={null}>
            <BeltSheet
              belt={myBelt.data.unseen.belt}
              me={{ spaceId: space.id, userId, day: data.day, xp: data.stats.xp }}
              onDone={() => {
                const seen = myBelt.data?.unseen?.belt;
                if (userId) queryClient.setQueryData(myBeltKey(space.id, userId), { ...myBelt.data, unseen: null });
                if (seen) void markBeltSeen(space.id, seen).catch(() => undefined);
              }}
            />
          </Suspense>
        )}
        {cardSheet}
      </div>
    </>
  );
}

const Chevron = ({ down, up }: { down?: boolean; up?: boolean }) => (
  <svg className={s.chev} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={down ? 'M6 9l6 6 6-6' : up ? 'M6 15l6-6 6 6' : 'M9 6l6 6-6 6'} />
  </svg>
);
const Tick = ({ className }: { className?: string }) => (
  <span className={className} aria-hidden="true">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
  </span>
);
const Lock = () => (
  <svg className={s.lock} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

/** One action on Today: its time, then a checkbox to screen readers ("Read 2 pages of Qur'an, after Fajr"). While
 *  ticking is paused it stays readable (aria-disabled, not disabled) but shows a lock and does nothing. */
function TaskRow({ big, title, note, target, when, done, tags, describedBy, paused, locked, onTick, onRetry, onMore }: {
  /** The next action, in a card of its own. */
  big?: boolean;
  title: string;
  /** "Asr time" on an excused day, "or Dhuhr" on a Friday. */
  note?: string;
  /** GOAL-REF: the action's daily target ("15-20 mins"), under its name as the old app showed it. */
  target?: string;
  when: string;
  done: boolean;
  tags: string[];
  describedBy?: string;
  paused: boolean;
  locked: boolean;
  onTick: () => void;
  /** TICK-STORAGE: set while this tap is neither on the phone nor on the server. */
  onRetry?: () => Promise<void>;
  /** PLACE-ACTIONS: "When do you usually do this?" (its time, or a long press); not for the built-in prayers. */
  onMore?: () => void;
}) {
  const inactive = paused || locked;
  const or = note?.startsWith('or ');
  const name = [or ? `${title} ${note}` : title, or ? null : note, target, when, ...tags.map((tag) => tag.toLowerCase())].filter(Boolean).join(', ');
  const press = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false });
  const stopPress = () => {
    if (press.current.timer !== null) window.clearTimeout(press.current.timer);
    press.current.timer = null;
  };
  const time = onMore
    ? <button type="button" className={`${s.when} ${s.whenEdit}`} aria-label={`When do you usually do ${title}? ${when}`} onClick={onMore}>{when}</button>
    // The next action has it all on one line: "Asr time · 4:03pm", "12:42pm · or Dhuhr".
    : <span className={s.when} aria-hidden="true">{big ? (or ? [when, note] : [note, when]).filter(Boolean).join(' · ') : when}</span>;
  return <>
    <div className={`${s.row} ${big ? s.big : ''}`}>
      {!big && when && time}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={name}
        aria-describedby={describedBy}
        aria-disabled={inactive || undefined}
        className={s.task}
        onClick={() => {
          if (press.current.fired) { press.current.fired = false; return; }
          if (!inactive) onTick();
        }}
        onPointerDown={onMore ? () => {
          press.current.fired = false;
          stopPress();
          press.current.timer = window.setTimeout(() => { press.current.fired = true; press.current.timer = null; onMore(); }, 550);
        } : undefined}
        onPointerUp={onMore ? stopPress : undefined}
        onPointerLeave={onMore ? stopPress : undefined}
        onPointerCancel={onMore ? stopPress : undefined}
        onContextMenu={onMore ? (e) => e.preventDefault() : undefined}
      >
        <span className={`${s.taskTitle} ${done ? s.taskDone : ''}`} aria-hidden="true">
          <span className={s.taskName}>{title}</span>
          {tags.map((tag) => <Fragment key={tag}> {tag === 'MUST' ? <Tag kind="must" /> : <span className={s.tag}>{tag}</span>}</Fragment>)}
          {[big ? null : note, target].filter(Boolean).map((line) => <span key={line} className={s.sub}>{line}</span>)}
        </span>
        <span className={`${s.check} ${done ? s.checkOn : ''}`} aria-hidden="true">{done ? <Tick /> : inactive ? <Lock /> : null}</span>
      </button>
      {big && (when || note) && time}
    </div>
    {onRetry && <NotSaved title={title} onRetry={onRetry} />}
  </>;
}

/** TICK-STORAGE: the phone couldn't store this tap and the server doesn't have it yet. Closing the app now loses it. */
function NotSaved({ title, onRetry }: { title: string; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <p className={s.unsaved} role="status">
      <span>Not saved</span>
      <span aria-hidden="true">·</span>
      <button type="button" disabled={busy} aria-label={`Retry saving ${title}`}
        onClick={() => { setBusy(true); void onRetry().finally(() => setBusy(false)); }}>
        {busy ? 'Trying…' : 'Retry'}
      </button>
    </p>
  );
}
