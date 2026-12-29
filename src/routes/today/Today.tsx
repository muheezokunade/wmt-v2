import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { GroupSwitch } from '../../app/GroupSwitch';
import { LoadError, Button, ButtonLink, HelpButton, ScreenSkeleton, Sheet, StoryCircle, storyStatus, TabHeader, skyEnd, useThemed } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { markBeltSeen, myBeltKey, shownBelt, useMyBelt } from '../../lib/belts';
import { familyTitle, initials } from '../../lib/families';
import { useAfterPaint } from '../../lib/afterPaint';
import { useClosedToday } from '../../lib/closedToday';
import { missCard, useMyMissItems, RECORD_MISS_NOTES } from '../../lib/missed';
import { useSleptOff } from '../../lib/sleptOff';
import { QUIET_DAYS, useFamilySpace } from '../../lib/familySpace';
import { lateFirstMonth, tooFewDays, monthLabel, reviewMonthFor, useMonthRecap, useMyFirstDay } from '../../lib/monthReview';
import { deadlineWords, isPaymentsConfigured, naira, useMembershipNowRead } from '../../lib/membership';
import { blockedNotice, fetchOverdue, overdueCard, overdueKey, useMyOverdue } from '../../lib/overdue';
import { useOnboarding, welcomeProgress } from '../../lib/onboardingState';
import { useShareCard } from '../../components/useShareCard';
import { STREAK_MILESTONES } from '../../lib/streaks';
import { anyWaiting, flushTicks, onTicksElsewhere, pendingFor, queueTick, sendTicksOnClose, unsavedFor, waitingBefore, waitingFor, waitingToSend, type PendingTick, type SentDay } from '../../lib/ticks';
import { holdUpdates } from '../../app/appUpdate';
import { FIRST_PRAYERS_APART_LINE, FIRST_PRAYERS_LINE, clockIn, hoursIn, missedLine, myDayKey, score, taskHour, taskWhen, useMustRule, useMyDay, useMyTomorrow, type DayTask, type MyDay, type PrayerHours, liveXp, mustLeftWords } from '../../lib/today';
import { formatHours } from '../../lib/time';
import { hasCoords, inZone, isFriday, lastKnownTimes, lastKnownTimesFor, placeNotFound, prayerPlaceKey, prayersFor, toHours, usePrayerTimes, type PrayerKey, type PrayerTimes } from '../../lib/prayer';
import { usePrayerLocation, usePrayerPlace } from '../../lib/prayerLocation';
import { rememberPlace, rememberedPlace } from '../../lib/prayerPlaceMemory';
import type { HowToId } from '../../lib/howto';
import { useProfile } from '../../lib/you';
import { DayArc } from './DayArc';
import { PrayersRow } from './PrayersRow';
import { familyCountWords, isPrayerKey, prayersLeftWords, reachedWord } from '../../lib/prayersApartDay';
import { BuddyCard } from './BuddyCard';
import { addDays as addDay, clearLegacyExcused, readLegacyExcused, startExcused } from '../../lib/excused';
import { buddyAction, owedNote, myBuddy, useBuddyNoteForMe } from '../../lib/buddy';
import { dismissPlaceCard, readPlaceState, savePlaceCard, setActionTime, showPlaceCard } from '../../lib/actionTime';
import { useTaskTargets } from '../../lib/actionTarget';
import type { Anchor } from '../../lib/goals';
import s from './Today.module.css';
import howToStyle from '../../components/HowTo.module.css';
import { PlaceActionsCard } from './PlaceActionsCard';
import { Again, quietLazy } from '../../app/quietLazy';
import { NO_CONNECTION } from '../../lib/wentWrong';
import { useUnreadCount } from '../../lib/inbox';
import { repeatsTitle } from '../../lib/repeatsTitle';

// Today's size (#27, 23 Dec): the tick sheet opens only after a tap, the bottom part (your week, the install card) sits
// below the first screen, and "I slept off" shows only on a missed day's card. A file that can't come never takes Today
// down (quietLazy): the two parts wait without showing, and are asked for again when the line is back.
const SleptOffButton = quietLazy(() => import('../grace/SleptOffButton').then((m) => m.SleptOffButton));
const TodayMore = quietLazy(() => import('./TodayMore').then((m) => m.TodayMore));
// TODAY-ROOM (Reviewer, #830 27 Dec): the excused-days card (below the rows, sisters only) comes once the page has painted.
const ExcusedDays = quietLazy(() => import('./ExcusedDays').then((m) => m.ExcusedDays));
// And "Watch how", with its video sheet. Meanwhile a stand-in of the same size holds its place, so nothing above the rows
// moves when it comes (Reviewer, 10:04).
const WatchHow = quietLazy(() => import('../../components/HowTo').then((m) => m.WatchHow), ({ label, className }) => (
  <span className={className ?? howToStyle.watch} style={{ visibility: 'hidden' }} aria-hidden="true">
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" className={howToStyle.play} />
    {label ?? 'Watch how (48s)'}
  </span>
));
// The tick sheet's file is fetched soon after Today opens, so a tap finds it there. If it still can't come, a tap says so.
const TickSheet = quietLazy(() => import('./TickSheet').then((m) => m.TickSheet), ({ title, onNo, failed, again }) =>
  failed ? <Sheet title={title} closeLabel="Close" onClose={onNo}><p role="alert">{NO_CONNECTION}</p><Again again={again} block /></Sheet> : null);

/** The share cards' own code comes when one is asked for, not with every opening of Today. */
const shareCards = () => import('../../lib/shareCard');
/** Only for someone with no city yet: the link under it works without it. */
// SALAH-ALERTS: loaded after Today has painted; it asks the salah_alerts flag itself and draws nothing while it's off.
const SalahAlertsToday = quietLazy(() => import('./SalahAlertsToday').then((m) => m.default));   // never Today's error page if its file can't come
const UseMyLocation = lazy(() => import('../../components/UseMyLocation').then((m) => ({ default: m.UseMyLocation }), () => ({ default: (() => null) as unknown as typeof import('../../components/UseMyLocation').UseMyLocation })));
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
// TODAY-BACK: the old way of writing a day ("Wednesday 13 January"; "Wed 13 January" beside the logo).
const dayTitle = (day: string, weekday: 'long' | 'short' = 'long', month = 'long' as 'long' | 'short') =>
  new Intl.DateTimeFormat('en-GB', { weekday, day: 'numeric', month, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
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
const newTarget = (title: string, target?: string) => (target && repeatsTitle(title, target) ? undefined : target);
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

/** Rough prayer hours, to group a day's actions before prayer times are known. */
const ROUGH_PRAYER_HOURS: Record<PrayerKey, number> = { fajr: 5.4, dhuhr: 13, asr: 16.25, maghrib: 18.5, isha: 20 };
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
/** NOTES-ON-WHATSAPP (Reviewer, #830 26 Dec): the missed-day film shows a note recorded in the app, so it's hidden while notes go on WhatsApp. */
const missedFilm = (): HowToId | undefined => (RECORD_MISS_NOTES ? '04-missed-a-day' : undefined);
type Card = { id: string; text: string; action?: { label: string; to?: string; onClick?: () => void }; see?: string | undefined; howto?: HowToId };

export function Component() {
  const unread = useUnreadCount();
  const auth = useAuth();
  const themed = useThemed();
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
  useEffect(() => { if (later) { void TickSheet.load().catch(() => undefined); void WatchHow.load().catch(() => undefined); } }, [later]);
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
  // FIRST-MONTH: not for a month they joined after the 25th of.
  const firstDay = useMyFirstDay(space.id, userId ?? undefined, Boolean(later && reviewMonth));
  // PAY-04: a renewal that didn't go through (grace, then ticking blocked; DEC-20, DEC-21).
  const { data: membership, read: membershipRead } = useMembershipNowRead(space.id, userId, later);
  const familyLive = useFamilySpace(space.id, userId, later);
  // MY-BUDDY: the primary buddy (kind 'buddy' only) and a voice note they sent me to listen to.
  const buddy = myBuddy(query.data);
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
  // TODAY-BACK: the list folds under its heading; tomorrow's plan opens from its own.
  const [open, setOpen] = useState(true);
  // TODAY-DONE (Muheez, #830 25 Dec 16:14): finished actions fold into one row, closed on every visit.
  const [showDone, setShowDone] = useState(false);
  const [said, setSaid] = useState('');
  const doneRef = useRef<HTMLButtonElement>(null);
  const [wholePlan, setWholePlan] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const { share, sheet: cardSheet } = useShareCard();
  // D-17 (Dec-39): the action waiting for "Yes" before it's ticked or unticked.
  const [confirm, setConfirm] = useState<{ id: string; done: boolean } | null>(null);
  // UNTICK-SAFE (Reviewer, #830 26 Dec): the action just ticked, and when. For a moment a tap on that same row doesn't open
  // "Uncheck this task?": it's a thumb tapping the same spot for the next one, not someone who wants it undone.
  const justTicked = useRef<{ id: string; at: number } | null>(null);
  // PLACE-ACTIONS: the action whose "When do you usually do this?" sheet is open, and the card's local state.
  const [placeVersion, setPlaceVersion] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // PRAYER-STILL (Reviewer, #830 27 Dec): the prayer hours that put the list in order are chosen once, when it first shows:
  // today's times if this phone has them, otherwise the last ones it had for this same place (a minute or two out). When
  // today's arrive later, only the words change; the rows don't move under a finger. A new order comes the next time
  // Today opens, when the day changes, or when the member sets an action's time here (placeVersion).
  // While a member's saved location is still loading (Today opened from another page first), the place they last used on
  // this phone stands in for it (Reviewer, 15:21): the same place, as nearly always, and nothing moves when it loads.
  const location = usePrayerLocation(userId);
  const locating = location.data === undefined && location.fetchStatus !== 'idle';
  const placeSettled = profile.data !== undefined && !locating;
  const placeId = prayerPlaceKey(place);
  const keptPlace = useMemo(() => (profile.data !== undefined && locating ? rememberedPlace(userId) : null), [userId, profile.data, locating]);
  useEffect(() => {
    if (userId && placeSettled) rememberPlace(userId, place && hasCoords(place) ? placeId : null);
  }, [userId, placeSettled, placeId, place]);
  const orderPlace = placeSettled ? placeId : keptPlace;
  const inZoneHours = (t: PrayerTimes | null) => (t && data ? hoursOf(inZone(t, data.time_zone)) : null);
  const orderSeed = (): PrayerHours | null =>
    placeSettled ? (pt ? hoursOf(pt) : inZoneHours(lastKnownTimes(place))) : inZoneHours(lastKnownTimesFor(keptPlace));
  const [order, setOrder] = useState<{ day: string; place: string | null; version: number; hours: PrayerHours | null } | null>(null);
  const seed = orderSeed();
  const sameRun = Boolean(order && data && order.day === data.day && order.version === placeVersion);
  const orderNow = sameRun && order!.place === orderPlace;
  // The location turned out to be another place than last time: its order comes once its times are known, in one change.
  const waitForPlace = sameRun && !orderNow && seed === null;
  if (data && (placeSettled || keptPlace) && !orderNow && !waitForPlace) setOrder({ day: data.day, place: orderPlace, version: placeVersion, hours: seed });
  const orderHours = orderNow || waitForPlace ? order!.hours : seed;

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

  // SYNC-LATER part B: ticks for an earlier day that reached us in this visit, said once above the list.
  const [landed, setLanded] = useState<SentDay[]>([]);
  const flushing = useRef(0);
  const flush = useCallback(async () => {
    if (!userId) return;
    flushing.current += 1;
    // TWO-TABS: ticks shown here that another copy of the app has taken off the list since. If the phone had this copy
    // asleep, it may not have been told.
    const goneElsewhere = [...shownPending.current].some(([id, day]) => !pendingFor(userId, day).has(id));
    const result = await flushTicks(userId, Date.now(), keepShown).finally(() => { flushing.current -= 1; });
    const sentDays = result.days ?? [];
    // Kept for every day; the page shows only the earlier ones.
    if (sentDays.length) setLanded((was) => [...was.filter((w) => !sentDays.some((d) => d.day === w.day)), ...sentDays.map((d) => ({ ...d, sent: d.sent + (was.find((w) => w.day === d.day)?.sent ?? 0) }))]);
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

  // TICK-WAITING part 3: the page is closed, or put away, with ticks still waiting: one more try that outlives the page.
  useEffect(() => {
    if (!userId) return undefined;
    const last = () => { if (anyWaiting(userId)) sendTicksOnClose(userId); };
    const hidden = () => { if (document.visibilityState === 'hidden') last(); };
    window.addEventListener('pagehide', last);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('pagehide', last); document.removeEventListener('visibilitychange', hidden); };
  }, [userId]);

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
  // TICK-LIMIT: and every 20 seconds by itself, because on a bad line that read may not get through either.
  useEffect(() => {
    if (!userId) return undefined;
    const id = window.setInterval(() => {
      if (!flushing.current && document.visibilityState === 'visible' && waitingToSend(userId)) void flush();
    }, 20_000);
    return () => window.clearInterval(id);
  }, [flush, userId]);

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
  // TICK-WAITING part 2: a tap that has waited about 5 seconds to reach the server says so, under its action and in one line
  // above the list, until it's in. The clock below moves the screen on while any wait.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!pending.size) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pending.size]);
  const earlier = data && userId ? waitingBefore(userId, data.day) : [];
  const waiting = data && userId ? new Set([...waitingFor(userId, data.day, WAIT_SAY_MS, clock)].filter((id) => !unsaved.has(id))) : new Set<string>();
  const holdReload = unsaved.size > 0;
  useEffect(() => (holdReload ? holdUpdates() : undefined), [holdReload]);
  // Unsent ticks win over the server's copy; read fresh on every render (a tick bumps the version).
  const tasks = (data?.tasks ?? [])
    .map((t) => ({ ...t, done: pending.get(t.id) ?? t.done }))
    .sort((a, b) => {
      // Comeback mode's focus actions first (D-06), then by time (prayer times when set, G-17).
      const fa = data?.focus?.includes(a.id) ? 0 : 1;
      const fb = data?.focus?.includes(b.id) ? 0 : 1;
      return fa - fb || taskHour(a, orderHours) - taskHour(b, orderHours) || a.title.localeCompare(b.title);
    });
  // PLACE-ACTIONS: moved members' actions all came across as "Any time"; 3 or more get the one-time card.
  const anyTime = tasks.filter((t) => t.anchor === 'any_time' && !t.builtin);
  // GOAL-REF: each action's daily target, under its name.
  const targets = useTaskTargets(tasks.filter((t) => !t.builtin).map((t) => t.id));
  const placeOpen = Boolean(data && userId) && showPlaceCard(readPlaceState(userId ?? ''), data?.day ?? '', anyTime.length);
  // TODAY-ROOM: its file comes as soon as the page has painted, only for those who will see it.
  useEffect(() => { if (later && sister) void ExcusedDays.load().catch(() => undefined); }, [later, sister]);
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

  // PRAYERS-APART: from the start date (my_day.prayers) the five prayers stand on their own, and the 80% is her own
  // actions. The server sends an unticked prayer as a MUST for yesterday's app; here a prayer's MUST is never counted.
  const apart = data.prayers ?? null;
  const prayerTasks = apart ? tasks.filter((t) => isPrayerKey(t.builtin)) : [];
  const own = apart ? tasks.filter((t) => !isPrayerKey(t.builtin)) : tasks;
  const listed = tasks.length;
  const total = own.length;
  const done = own.filter((t) => t.done).length;
  // F-16 review: an open MUST fails the day (engine rule), so the screen must not call it on track.
  const mustLeft = own.filter((t) => t.must && !t.done).length;
  const prayersLeft = apart?.compulsory ? prayerTasks.filter((t) => !t.done).length : 0;
  // SALAH-ALERTS: "Salah alerts are on…" (the card asks the flag itself, once Today has painted). Where it goes is below.
  const salahAlerts = userId && later && (tasks.some((t) => t.builtin) || window.location.pathname.startsWith('/dev/')) ? (
    <Suspense fallback={null}>
      <SalahAlertsToday spaceId={space.id} builtin={tasks.some((t) => t.builtin)} userId={userId}
        place={place ? (place.city || 'near you') : null} method={profile.data?.prayer_method ?? 3} day={data.day} lost={Boolean(place?.city) && placeNotFound(prayerTimes.error)} />
    </Suspense>
  ) : null;
  const prayersAll = prayerTasks.length > 0 && prayerTasks.every((t) => t.done);
  const own0 = score(done, total, data.standard_pct, mustLeft, mustRule.data ?? true);
  // With no own actions the prayers decide it (perfect when all five are ticked), as the close does.
  const sc = !apart ? own0 : total === 0
    ? { pct: prayerTasks.length ? Math.floor((prayerTasks.filter((t) => t.done).length * 100) / prayerTasks.length) : 0,
        perfect: prayersAll, met: prayersAll || (prayerTasks.length > 0 && !apart.compulsory && prayerTasks.some((t) => t.done)), need: 0, mustOpen: false }
    : { ...own0, met: own0.met && prayersLeft === 0, perfect: own0.perfect && (prayersAll || !apart.compulsory) };
  // FIRST-PRAYER-DAY (Reviewer, #830 29 Dec 18:10): on a first prayer day the prayers aren't compulsory yet, but with no
  // actions of her own they are all there is to do, so the header says "5 prayers to go", never "0 to go".
  const prayersToGo = apart && total === 0 && !sc.met ? prayerTasks.filter((t) => !t.done).length : prayersLeft;
  const prayersWord = `${prayersToGo} prayer${prayersToGo === 1 ? '' : 's'}`;
  const mustOnly = sc.mustOpen && sc.need === 0;
  const xpNow = liveXp(data.stats.xp, { closed: Boolean(data.result), dayOff: Boolean(data.day_off), perfect: sc.perfect, met: sc.met });
  const mustWords = mustLeft === 1 ? 'action' : 'actions';
  const lockLabel = clockIn(data.time_zone, new Date(lockAt));
  const minsLeft = Math.max(1, Math.floor((lockAt - now) / 60_000));
  const belt = shownBelt(liveXp(data.stats.xp, { closed: Boolean(data.result), dayOff: Boolean(data.day_off), perfect: sc.perfect, met: sc.met }), myBelt.data?.belt);
  // RULES-FIRST: no first day yet, so nothing of tomorrow's is shown or counted, and nothing closes.
  const noFirstDay = Boolean(data.rules_first) && listed === 0;
  // NEWCOMERS: their first counted day is more than a day away (the season's first day): they practise until then. As in
  // lib/firstDay.ts, written here so Today takes no shared chunk for it (the 212 KB limit).
  const nextDay = new Date(`${data.day}T12:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const practise = data.first_day && data.first_day > nextDay.toISOString().slice(0, 10)
    ? new Date(`${data.first_day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : null;
  const practiseLine = (on: string) => `Your first day is ${on}. Until then, practise: nothing counts against you.`;
  // NEWCOMERS (Reviewer, #830 25 Dec): any day before the first counted one, the eve included, says so, not "4 more for 80%" or "Lock".
  const practiceDay = Boolean(data.first_day && data.first_day > data.day);
  const preview =
    listed === 0 && !noFirstDay && tmr && tmr.tasks.length > 0
      ? [...tmr.tasks].sort((a, b) => taskHour(a, tmrPrayers) - taskHour(b, tmrPrayers) || a.title.localeCompare(b.title))
      : null;
  const previewSalah = Boolean(preview?.some((t) => t.builtin));
  const showPlan = () => {
    setOpen(true);
    setWholePlan(true);
    listRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    listRef.current?.focus({ preventScroll: true });
  };

  function tick(taskId: string, isDone: boolean) {
    if (!userId || !data || locked || blocked) return;
    setNotice(null);
    queueTick({ userId, taskId, day: data.day, done: !isDone, spaceId: space.id });
    setVersion((v) => v + 1);
    void flush();
  }

  const missedUnread = notLoaded(missItems); // the server's overdue list has this to fall back on
  let subline: string;
  // FIRST-NIGHT (#27, 22 Dec): a day with no actions has no result to wait for. After the lock it reads as before it,
  // so someone who joins at 11:20pm sees tomorrow's plan, not "Your result comes in a few minutes". DAY-ONE: the same once
  // the day has closed, moments after the lock: its result is only that there was nothing to do (no_tasks).
  const nothingToCount = listed === 0 && !closedAs;
  const dayOff = locked ? data.result?.status : data.day_off;
  if (dayOff === 'leave') subline = locked ? 'A leave day. Your streak is safe.' : 'A leave day. Nothing counts today; your streak is safe.';
  else if (dayOff === 'free') subline = locked ? 'A free day for everyone.' : 'A free day for everyone. Nothing counts today.';
  else if (dayOff === 'paused') subline = "You're paused. Nothing counts until your pause ends.";
  else if (practiceDay && listed > 0) subline = 'of today · Practice day';
  else if (locked && !nothingToCount) {
    // TODAY-BACK (Reviewer, 24 Dec): the old dial's words.
    const r = closedAs?.status;
    // P-08: the coins are said once, in "Today counted" under the dial, with how many they now have.
    subline = r === 'perfect' ? 'Perfect day · +20 XP'
      : r === 'met' ? 'The day counted · +10 XP'
        : r === 'missed' && closedAs ? missedLine(closedAs, data.standard_pct, apart?.left.length ? prayersLeftWords(apart.left, data.day) : undefined)
          : `Locked at ${lockLabel}. Your result comes in a few minutes.`;
  } else if (noFirstDay) subline = 'Nothing counts yet.';
  else if (listed === 0) {
    subline = preview
      ? `action${preview.length === 1 ? '' : 's'} tomorrow`
      : data.has_goals
        ? 'Your actions start tomorrow.'
        : 'No actions today yet.';
  } else if (sc.perfect) subline = 'Perfect day · +20 XP';
  else if (sc.met) subline = 'The day counts · +10 XP';
  else if (apart && prayersToGo > 0 && (own0.met || total === 0)) subline = `${prayersWord} left`;
  else if (mustOnly) subline = `of ${apart ? 'actions' : 'today'} · tick your MUST ${mustWords} for the day to count`;
  else subline = `of ${apart ? 'actions' : 'today'} · ${sc.need} more for ${data.standard_pct}%`;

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
  // FEE-DEADLINE: overdue after the deadline (the close of its day), not at it.
  const feeOverdue = Boolean(sub && (sub.status === 'blocked' || (sub.status === 'past_due' && sub.grace_ends_at && Date.parse(sub.grace_ends_at) < now)));
  // OVERDUE-UX: the server's reading wins; only if it can't be read does Today work it out itself.
  const owed = overdue.data;
  const blocked = owed ? owed.length > 0 : Boolean(miss?.blocked) || feeOverdue;
  // PAUSED-TODAY (Reviewer, #830 29 Dec 21:35, 2): nothing to do today but the way back, so no count of what's left. Even a day
  // that reached 80% before the pause only counts once that is done, so the dial promises nothing either.
  const pausedNow = blocked && !locked && !dayOff && !practiceDay && listed > 0;
  if (pausedNow) subline = `of ${apart ? 'actions' : 'your day'} so far`;
  const owedCard = owed && owed.length ? overdueCard(owed, data.time_zone, isPaymentsConfigured) : null;
  // MISSED-DAY-PAGE: my own missed day, whole: what I left, what I did and when. Not for a buddy's note or the fee.
  const owedDay = owed?.[0] && (owed[0].kind === 'reflection_note' || owed[0].kind === 'donation') ? owed[0].day : undefined;
  if (owedCard) {
    cards.push({ id: 'overdue', text: owedCard.text, action: owedCard.action ?? undefined, see: owedDay, howto: owed?.[0]?.kind === 'membership_fee' ? undefined : missedFilm() });
  }
  if (miss) cards.push({ id: `miss:${miss.to}`, text: miss.text, action: { label: miss.label, to: miss.to }, see: miss.see, howto: missedFilm() });
  // D-21: while this month's voucher is there, the card for my own missed day offers "I slept off".
  const ownMiss = due.find((i) => i.status === 'open' && i.member_id === userId && miss?.to === `/today/item/${i.id}`);
  // OVERDUE-UX: or, when the server names my own overdue day first, that day.
  const ownOwed = owed?.[0] && owed[0].status === 'open' && (owed[0].kind === 'reflection_note' || owed[0].kind === 'donation') ? owed[0] : null;
  const ownDay = ownOwed?.day ?? ownMiss?.day ?? null;
  const sleptOffDay = ownDay && sleptOff.data?.enabled && sleptOff.data.available ? ownDay : null;
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: data.time_zone }).format(new Date(iso));
  const fee = membership?.plan ? naira(membership.plan.amount_kobo) : null;
  // FEE-WORDS (Muheez, 25 Dec): "your 10 days", from the group's own number.
  const tenDays = membership?.plan?.trial_days ? `${membership.plan.trial_days} days` : 'free days';
  if (sub && feeDue) {
    const graceOver = feeOverdue;
    const by = sub.grace_ends_at ? deadlineWords(sub.grace_ends_at, data.time_zone) : null;
    // PAY-07: a trial that ended unpaid has never had a paid month.
    const afterTrial = !sub.current_period_end;
    cards.push({
      id: 'fee',
      text: graceOver
        ? afterTrial
          ? `Ticking is paused until the${fee ? ` ${fee}` : ''} fee is paid.`
          : `Ticking is paused until the${fee ? ` ${fee}` : ''} fee is paid.`
        : afterTrial
          ? sub.under_notice ? `${space.name} isn’t free any more. Pay${fee ? ` ${fee}` : ''}${by ? ` by ${by}` : ''} to keep ticking.`
            : `Your ${tenDays} have ended. To stay with us, pay${fee ? ` ${fee}` : ''}${by ? ` by ${by}` : ''} and keep ticking.`
          : sub.refunded_kobo
            ? `Your ${naira(sub.refunded_kobo)} was refunded. To keep ticking, pay${by ? ` by ${by}` : ' now'}.`
          : membership?.card
            ? `This month’s${fee ? ` ${fee}` : ' fee'} didn’t go through. Renew${by ? ` by ${by}` : ''} to keep ticking.`
            : // PAY-BETA-3: no saved card, so nothing was tried: it's simply due.
              // FEE-WORDS (Reviewer, 12:42): a month due keeps its plain words.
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
        : `Your ${tenDays} end ${shortDate(sub.trial_ends_at)}. If WMT is working for you, stay with us:${fee ? ` ${fee} a month` : ' the fee'} keeps the platform and community running. Pay now, and your month starts when your ${tenDays} end.`,
      action: { label: sub.under_notice ? 'Choose' : 'Pay', to: '/you/membership' },
    });
  }
  // D-16: the welcome, on a new member's empty first day, is under the dial. Only a payment comes with it.
  // RULES-FIRST: or, if they put the welcome off before the rules, when Day 1 comes.
  const welcoming = Boolean(data.rules_first || (preview && tmr?.first_day && (!locked || nothingToCount)));
  const withWelcome = welcoming ? cards.length : Infinity;
  if (!locked && !practiceDay && listed > 0 && minsLeft <= 60 && !sc.perfect) {
    cards.push({
      id: 'lock',
      text: apart && prayersToGo > 0
        ? `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. ${apart.left.length ? prayersLeftWords(apart.left, data.day) : prayersToGo > 1 ? `${prayersWord} aren’t` : 'A prayer isn’t'} ticked yet.`
        : sc.met
        ? `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. ${total - done + prayerTasks.filter((t) => !t.done).length} more for a perfect day.`
        : mustOnly
          ? `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. Your MUST ${mustWords} ${mustLeft === 1 ? 'is' : 'are'} still open.`
          : `Your actions lock in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}. ${sc.need} more for ${data.standard_pct}%.`,
      action: { label: 'Show actions', onClick: showPlan },
    });
  }
  // Evening close (C4): from 8pm, until the day is closed or locked.
  if (!locked && listed > 0 && evening && closedToday.data === false) {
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
  if (reviewMonth && monthRecap.data && !monthRecap.data.review && !tooFewDays(monthRecap.data)
    && (firstDay.isError || (firstDay.isSuccess && query.data && !lateFirstMonth(reviewMonth, firstDay.data, query.data.day)))) {
    const name = monthLabel(reviewMonth).split(' ')[0];
    cards.push({
      id: `month-review:${reviewMonth}`,
      text: monthRecap.data.ready ? `Your ${name} recap is ready. Review the month in 2 minutes.` : `${name} ends soon. Review your month.`,
      action: { label: `Review ${name}`, to: `/goals/review/${reviewMonth}` },
      });
    }
  // CARD-02: something worth sharing, as a card for WhatsApp status.
  // Once the day has closed, only the close says it was perfect: something overdue can make a fully ticked day a missed one.
  // SAYS-OTHERWISE 6: from the start date, with none of her own the card is the five prayers; with neither (excused, no
  // actions) there's nothing to show, so no card.
  const cardPrayers = apart && total === 0 && prayersAll ? prayerTasks.length : 0;
  if ((data.result ? data.result.status === 'perfect' : sc.perfect) && (!apart || total > 0 || cardPrayers > 0)) {
    cards.push({ id: 'share-perfect', text: 'Perfect day, alhamdulillah. Share it?', action: { label: 'Share', onClick: () => share(async () => (await shareCards()).perfectDayCard(data.day, apart ? done : done || total, { streak: data.stats.streak, xp: data.stats.xp }, cardPrayers)) } });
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
  // B-02 (UX audit; Reviewer, #830 26 Dec 09:30): a missed day's deadline goes where the overdue card goes, above Today's
  // actions, with the same words and buttons. Once only: it's no longer at the bottom.
  const missUp = Boolean(isMiss && !urgent);
  const nextStep = card && !urgent && (
    <section className={missUp ? `${s.card} ${s.cardUp}` : s.card} aria-label="Next step">
      <p className={s.cardText}>{card.text}</p>
      <div className={s.cardActions}>
        {card.action?.to ? (
          <ButtonLink variant="secondary" to={card.action.to}>{card.action.label}</ButtonLink>
        ) : card.action ? (
          <Button variant="secondary" onClick={card.action.onClick}>{card.action.label}</Button>
        ) : null}
        {card.see && <ButtonLink variant="secondary" to={`missed/${card.see}`}>See what happened</ButtonLink>}
        {sleptOffDay && isMiss && userId && (
          <Suspense fallback={null}><SleptOffButton spaceId={space.id} userId={userId} day={sleptOffDay} to={`slept-off/${sleptOffDay}`} /></Suspense>
        )}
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
  // D-15: the Voice note round button opens the next open voice-note item, or Close your day.
  const nextVoice = due
    .filter((i) => i.status === 'open' && i.kind !== 'donation')
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))[0];
  const voiceTo = nextVoice ? `/today/item/${nextVoice.id}` : '/today/close';
  const nowHour = hoursIn(data.time_zone, new Date(now), data.day);
  const row = (t: DayTask) => {
    const { title, note } = nameOf(t, remember);
    const when = whenOf(t, prayers);
    return (
      <TaskRow
        key={t.id}
        id={t.id}
        title={title}
        note={note}
        target={t.builtin ? undefined : newTarget(t.title, targets.data?.get(t.id))}
        when={when}
        time={t.anchor === 'at_time' && !t.builtin ? when : undefined}
        done={t.done}
        tags={[...(t.must ? ['MUST'] : []), ...(data.focus?.includes(t.id) ? ['Focus'] : []), ...(t.bonus ? ['Bonus'] : [])]}
        describedBy={t.bonus ? 'bonus-note' : undefined}
        paused={blocked && !locked}
        locked={locked}
        onTick={() => {
          const last = justTicked.current;
          if (t.done && last?.id === t.id && Date.now() - last.at < UNTICK_PAUSE_MS) return;
          setConfirm({ id: t.id, done: t.done });
        }}
        onRetry={unsaved.has(t.id) ? flush : undefined}
      />
    );
  };
  const plan = tmr && [...tmr.tasks].sort((a, b) => taskHour(a, tmrPrayers) - taskHour(b, tmrPrayers) || a.title.localeCompare(b.title));
  const planRows = (rows: DayTask[]) => (
    <ul className={s.plan} aria-label="Tomorrow's actions">
      {rows.map((t) => {
        const { title, note } = nameOf(t, remember);
        return (
          <li key={t.id} className={s.task}>
            <span className={s.taskWhen}>{whenOf(t, tmrPrayers)}</span>
            <span className={s.taskTitle}>{title}{t.must && <span className={s.must}>MUST</span>}{note && <span className={s.taskTime}>{note}</span>}</span>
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
  const myPct = (theirs: number | null) => (closedAs ? (closedAs.pct ?? theirs) : listed > 0 ? sc.pct : theirs);
  // Me, my buddy, then the rest by name: the same order as Community.
  const rank = (m: { me: boolean; buddy: boolean }) => (m.me ? 0 : m.buddy ? 1 : 2);
  const circles = [...(family?.members ?? [])].sort((a, b) => rank(a) - rank(b) || (a.first_name ?? '').localeCompare(b.first_name ?? '')).slice(0, 5);
  // FAMILY-MUST: at 80% or more with a MUST action open isn't on track: that one open makes the day missed.
  const mustOpen = (family?.members ?? []).filter((m) => !m.me && mustLeftWords(m.must_left));
  // Only my buddy has one left, and the buddy card already says it. (After a missed day that card says the miss instead.)
  const buddySaysIt = mustOpen.length === 1 && mustOpen[0]!.buddy && !buddyDue?.missed;
  // My own circle follows the same rule (Reviewer, 23 Dec): a MUST still open, or my day closed as missed, isn't on track.
  const myMustLeft = closedAs ? (closedAs.status === 'missed' ? 1 : 0) : ((mustRule.data ?? true) ? mustLeft : 0) + prayersLeft;
  const onTrack = (family?.members ?? []).filter((m) => !mustOpen.includes(m) && !(m.me && myMustLeft) && ((m.me ? myPct(m.pct) : m.pct) ?? -1) >= data.standard_pct).length;
  const arcPrayers = (day: string | undefined, times: PrayerTimes | null | undefined) =>
    times ? prayersFor(day).map((p) => ({ label: p.label, hour: toHours(times[p.key]), time: times[p.key] })) : [];
  const arcTimes = preview ? tmrPrayers : prayers;
  const allPaused = data.set_aside?.every((t) => t.why === 'paused');
  const asideTitle = allPaused ? 'Paused today' : data.set_aside?.some((t) => t.why === 'paused') ? 'Set aside today' : 'Paused while you’re excused';
  // TODAY-DONE: below the done row, only what's still open, in its prayer group; a group with nothing left goes. A tap
  // that isn't saved yet stays where it is (the live page's rule, cbb2893a), so nothing jumps away under the finger.
  // TICK-STILL (Reviewer, #830 27 Dec 11:13): a tick still on its way stays where the tick put it. Brought back into the list
  // about 5 seconds later, with a line under it, it pushed every action below down 83 px (and the line above the list 60 px
  // more) at a moment no thumb could see coming, so a tap meant for the next action landed on another one. The line under
  // the actions says how many are still waiting.
  const isOpen = (t: DayTask) => !t.done || unsaved.has(t.id);
  const finished = [...own, ...bonus].filter((t) => !isOpen(t));
  // TICK-STILL: of those, how many are still on their way to the server (about 5 seconds and more).
  const sendingDone = finished.filter((t) => waiting.has(t.id)).length;
  const openBonus = bonus.filter(isOpen);
  const groups = groupTasks(own.filter(isOpen), { prayers: orderHours, shown: prayers, labels: prayersFor(data.day), focus: data.focus ?? [] });
  // Prayers are named first, as on the live page.
  const doneNames = [...finished.filter((t) => t.builtin), ...finished.filter((t) => !t.builtin)].map((t) => nameOf(t, remember).title);
  const doneLine = doneNames.length > 3 ? `${doneNames.slice(0, 2).join(', ')} and ${doneNames.length - 2} more`
    : doneNames.length > 1 ? `${doneNames.slice(0, -1).join(', ')} and ${doneNames[doneNames.length - 1]}` : doneNames[0] ?? '';
  // TODAY-BACK: the old list heading.
  const headStatus = locked && !nothingToCount ? 'Locked'
    : data.day_off ? { leave: 'Leave day', free: 'Free day', paused: 'Paused' }[data.day_off]
      : listed === 0 || noFirstDay ? null
        : pausedNow ? 'Ticking is paused'
        : sc.met ? 'On track'
          // PRAYERS-APART: one number for both (Reviewer, c679), so the header keeps one line at 320. "5 to go", as on every
          // other day: "5 prayers left" under the % says what they are (Reviewer, #830 29 Dec 19:42; "· 5 prayers to go"
          // broke onto a second line at 390).
          : apart && prayersToGo > 0 && (own0.met || total === 0) ? `${prayersToGo} to go`
            : mustOnly ? 'MUST open'
              : `${sc.need + prayersLeft} to go`;
  const listSub = pausedNow ? `Paused${done ? ` · ${done} of ${total} done` : ''}` : `${done} of ${total} done · ${practiceDay ? 'practice day' : locked ? `locked at ${lockLabel}`
    : blocked ? ((owed ? owed[0]?.kind === 'membership_fee' : feeOverdue && !miss?.blocked) ? 'paused until your membership is renewed' : 'paused until your overdue item is done')
      : minsLeft <= 60 ? `locks in ${minsLeft} min` : `locks ${lockLabel}`}`;
  const wayBackCard = card && urgent && (
      <section className={s.alert} aria-label="Ticking is paused">
        <p className={s.alertText}>{card.text}</p>
        {card.action && <ButtonLink to={card.action.to ?? '/today'}>{card.action.label}</ButtonLink>}
        {card.see && <ButtonLink variant="secondary" to={`missed/${card.see}`}>See what happened</ButtonLink>}
        {sleptOffDay && (card.id.startsWith('miss:') || card.id === 'overdue') && userId && (
          <Suspense fallback={null}><SleptOffButton spaceId={space.id} userId={userId} day={sleptOffDay} to={`slept-off/${sleptOffDay}`} variant="secondary" /></Suspense>
        )}
        {card.howto && <WatchHow id={card.howto} />}
      </section>
    );
  const chevron = (turned: boolean) => (
    <svg className={`${s.chev} ${turned ? s.chevOpen : ''}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );


  // G-17 (audit, 6 Dec): never silently without prayer times. PRAYER-NOTE (Reviewer, #830 27 Dec): the times can fail
  // seconds after the list shows, so the note takes no room above the list. In Dawn and Dusk it sits in the hero's
  // skyline band, which is there anyway; in Plain it goes after everything on Today, where nothing below it moves.
  const prayerNote = place?.city && placeNotFound(prayerTimes.error) ? (
    <p className={themed ? s.skyNote : s.endNote} role="status">We can&apos;t find prayer times for {place.city}. Check your city in <Link to="/you/settings">Settings</Link>.</p>
  ) : place && prayerTimes.isError ? (
    <p className={themed ? s.skyNote : s.endNote} role="status">Prayer times couldn&apos;t load. They&apos;ll show when you&apos;re back online.</p>
  ) : prayerTimes.data?.stale ? (
    <p className={themed ? s.skyNote : s.endNote} role="status">Prayer times from {prayerTimes.data.day}: today&apos;s couldn&apos;t load.</p>
  ) : null;
  return (
    <>
      {/* TODAY-BACK (Reviewer, 24 Dec): the old header: the logo in Dawn and Dusk, and the day's status ("4 to go"). The group
          switch shows only for someone in two groups; the day's kind only on a leave day, Jumu'ah or an excused day. */}
      <TabHeader
        logo
        title="Today"
        groups={<GroupSwitch />}
        unread={unread}
        initials={initials(profile.data?.first_name ?? null)}
        subline={
          <>
            {/* PAUSED-TODAY: "Tue 5 Jan", so the longest date still fits on one line at 390 with "Ticking is paused". */}
            {pausedNow ? dayTitle(data.day, 'short', 'short') : dayTitle(data.day, themed ? 'short' : 'long')}
            {!data.day_off && !pausedNow && (remember ? ' · Excused day' : isFriday(data.day) ? " · Jumu'ah" : '')}
            {headStatus && (
              <>
                {pausedNow ? '\u00a0· ' : ' · '}
                <span className={sc.met && !locked && !pausedNow ? s.statusOk : s.status}>{headStatus}</span>
              </>
            )}
          </>
        }
      />
      <div className={s.body} data-tablet="" data-laptop="">
        {/* TODAY-BACK (Muheez, 24 Dec): Today as it was before #789, with everything fixed since. */}
        <section data-sky-end="" data-sky-panel="" ref={skyEnd} className={s.hero} aria-label={listed === 0 ? 'Your day' : `Your day, until ticking closes at ${lockLabel}`}>
          {pausedNow && wayBackCard}
          <DayArc
            startHour={arcTimes ? Math.min(arcTimes.fajr, 5.5) : 5}
            endHour={hoursIn(data.time_zone, new Date(lockAt), data.day)}
            nowHour={preview ? null : nowHour}
            prayers={preview ? (tmrTimes ? arcPrayers(tmr?.day, tmrTimes) : previewSalah ? prayersFor(tmr?.day).map((p) => ({ label: p.label, hour: ROUGH_PRAYER_HOURS[p.key], time: '' })) : []) : arcPrayers(data.day, pt)}
            tasks={preview ? preview.map((t) => ({ hour: taskHour(t, tmrPrayers), done: false })) : [...tasks, ...bonus].map((t) => ({ hour: taskHour(t, prayers), done: t.done }))}
            figure={preview ? preview.length : (closedAs?.pct ?? sc.pct)}
            unit={preview ? undefined : '%'}
            subline={subline}
            narrow={Boolean(apart)}
            closes={listed === 0 || practiceDay ? undefined : lockLabel}
          />
          {themed && prayerNote}
          {zoneMismatch && (
            <p className={s.zoneNote} role="note">
              Your prayer {place?.lat !== undefined ? 'location' : 'city'} is on {zoneMismatch.replace(/_/g, ' ')} time; your day runs on {data.time_zone.replace(/_/g, ' ')}.{' '}
              <Link to="/you/settings">Change your time zone</Link> if you live there.
            </p>
          )}
          {data.rules_first ? (
            <div className={s.welcome}>
              <p className={s.welcomeText}>{practise ? practiseLine(practise) : 'Your first day starts the day after you accept the rules. Until then, nothing counts against you.'}</p>
              <ButtonLink block to={`/welcome/${onboarding.data?.step ?? 1}`}>Finish setting up</ButtonLink>
            </div>
          ) : welcoming && preview ? (
            <div className={s.welcome}>
              <h2 className={s.welcomeTitle}>Welcome{profile.data?.first_name ? `, ${profile.data.first_name}` : ''}.{practise ? '' : ' You start tomorrow.'}</h2>
              <p className={s.welcomeText}>{practise ? `${practiseLine(practise)} Practice starts tomorrow.` : `${preview.length} action${preview.length === 1 ? ' is' : 's are'} waiting. Nothing to tick today.`}</p>
              {/* They put the last steps off after accepting the rules: the card further down waits behind this box. */}
              {onboarding.data && !onboarding.data.completed_at && <ButtonLink block to={`/welcome/${onboarding.data.step}`}>Finish setting up</ButtonLink>}
              <Button block variant={onboarding.data && !onboarding.data.completed_at ? 'secondary' : 'primary'} onClick={showPlan}>See tomorrow&apos;s plan</Button>
              <WatchHow id="02-today" label="Watch how a day works (48s)" className={s.watch} />
            </div>
          ) : practise ? (
            <div className={s.welcome}>
              <p className={s.welcomeText}>{practiseLine(practise)}</p>
            </div>
          ) : (
            <div className={s.stats}>
              <div>
                <div className={s.statValue}>{data.stats.streak}</div>
                <div className={s.statLabel}>day streak</div>
              </div>
              <div>
                <div className={s.statValue}>{fmt(xpNow)}</div>
                <div className={s.statLabel}>XP</div>
              </div>
              <div>
                <div className={s.statValue}>
                  <span className={s.beltDot} style={{ background: belt.color }} aria-hidden="true" />
                  {belt.name}
                </div>
                <div className={s.statLabel}>belt</div>
              </div>
            </div>
          )}
        </section>

        {/* MY-BUDDY: right under the day, so a member always sees who their buddy is and what's due. */}
        {/* SOLO: a solo member isn't waiting for a family: only the buddy card. NEWCOMERS: or while they practise. */}
        {!family && !data.solo && (tmr?.first_day || practise) ? (
          <section className={s.familySoon} aria-label="Your buddy and family">
            <h2 className={s.familySoonTitle}>Your buddy and family</h2>
            <p className={s.familySoonText}>You&apos;ll be placed {practise ? 'before your first day' : 'within 24 hours'}. We&apos;ll tell you when they&apos;re ready.</p>
          </section>
        ) : (
          <BuddyCard buddy={buddy} standard={data.standard_pct} today={data.day} action={buddyDue} apart={Boolean(apart)}
            asked={Boolean(urgent && card?.action?.to && card.action.to === buddyDue?.to)} />
        )}

        {/* On a tablet or a laptop this is the second column. */}
        <div className={s.side}>
        {notice && <p className={s.notice} role="alert">{notice}</p>}

        {/* B-01: a deadline or the fee can't go unsaid because its read failed. Not "nothing owed": we don't know. */}
        {(missedUnread || notLoaded(membershipRead)) && (
          <LoadError strip
            what={missedUnread && notLoaded(membershipRead) ? 'your missed days or membership fee' : missedUnread ? 'your missed days' : 'your membership fee'}
            reads={[missItems, membershipRead]} />
        )}

        {/* UI audit finding 1: the way back to ticking, above the list once the day has locked; before that it leads the page. */}
        {!pausedNow && wayBackCard}

        {missUp && nextStep}

        {/* After closing: how the day closed, in one slim box above the list (the words since #789). */}
        {closedAs && listed > 0 && (
          <section className={s.closed} aria-label="How today closed">
            <h2 className={s.closedLabel}>{closedAs.status === 'missed' ? 'Today didn’t count' : closedAs.status === 'perfect' ? 'Perfect day' : 'Today counted'}</h2>
            {/* A missed day's reason is on the dial. */}
            {closedAs.status !== 'missed' && <p className={s.closedTitle}>Day {data.stats.streak} in a row, alhamdulillah</p>}
            {closedAs.status !== 'missed' && (
              <p className={s.closedText}>
                {/* P-08: what a coin is for, in Leave and grace's words, said once here and not on the dial. */}
                {closedAs.status === 'perfect' ? '+20 XP and +3 coins.' : '+10 XP and +1 coin.'} You now have {fmt(data.stats.coins)} coin{data.stats.coins === 1 ? '' : 's'}, to cover a voice note or a donation you owe.
              </p>
            )}
          </section>
        )}

        <div className={s.list} ref={listRef} tabIndex={-1}>
          <p className={s.said} role="status">{said}</p>
          {preview ? (
            // D-16: tomorrow's plan on an empty day, with times; nothing to tick until tomorrow.
            <>
              <button type="button" className={s.listHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <span style={{ flex: 1 }}>
                  <span className={s.listTitle}>{tomorrowTitle}</span>
                  <span className={s.listSub}>{preview.length} action{preview.length === 1 ? '' : 's'}</span>
                </span>
                {chevron(open)}
              </button>
              {open && planRows(preview)}
              {/* SALAH-LOC: a gentle prompt, only inside the open plan and only with no city or location set. */}
              {open && previewSalah && !place && (
                <div className={s.locationPrompt}>
                  <p className={s.locationPromptText}>See prayer times on your day</p>
                  {userId && <Suspense fallback={<div className={s.locationWait} />}><UseMyLocation userId={userId} method={profile.data?.prayer_method ?? 3} day={data.day} /></Suspense>}
                  <Link to="/you/settings" className={s.cityPrompt}>
                    <span>Or add your city</span>
                    {chevron(false)}
                  </Link>
                </div>
              )}
            </>
          ) : (
            <>
              {/* PRAYERS-APART: the five prayers as their own small group, above her own actions. */}
              {apart && prayerTasks.length > 0 && (
                <PrayersRow
                  tasks={prayerTasks.map((t) => ({ id: t.id, key: t.builtin as string, title: nameOf(t, remember).title, spoken: t.title, when: taskWhen(t, prayers), done: t.done }))}
                  remember={remember}
                  inactive={locked || blocked}
                  paused={pausedNow}
                  onTick={(id, isDone) => {
                    const last = justTicked.current;
                    if (isDone && last?.id === id && Date.now() - last.at < UNTICK_PAUSE_MS) return;
                    setConfirm({ id, done: isDone });
                  }}
                />
              )}
              {/* SALAH-ALERTS (Reviewer, #830 28 Dec 11:14): about the prayers, so when they stand apart it sits straight under them,
                  above Today's actions, open or folded. Without the date it stays inside the list, as before. */}
              {apart && salahAlerts}
              <button type="button" className={s.listHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <span style={{ flex: 1 }}>
                  <span className={s.listTitle}>Today&apos;s actions</span>
                  <span className={s.listSub}>{total > 0 ? listSub : apart && listed > 0 ? 'None of your own today' : noFirstDay ? 'From your first day' : 'None today'}</span>
                </span>
                {/* TH-01: the designs' progress ring, in Dawn and Dusk (the line above says the same in words). */}
                {!pausedNow && <svg className={s.listRing} width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
                  <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" className={s.listRingTrack} />
                  <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" strokeLinecap="round" className={s.listRingFill}
                    pathLength={100} strokeDasharray={`${total ? Math.round((done / total) * 100) : 0} 100`} transform="rotate(-90 20 20)" />
                  {total > 0 && done === total && <path d="M13 20.5l4.5 4.5L27 15.5" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={s.listRingFill} />}
                </svg>}
                {chevron(open)}
              </button>
              {/* SALAH-ALERTS: the card asks the flag itself, once Today has painted. */}
              {!apart && open && salahAlerts}
              {open && placeOpen && !pausedNow && userId && (
                <PlaceActionsCard
                  actions={anyTime.map((t) => ({ id: t.id, title: t.title }))}
                  onSave={savePlaces}
                  onNotNow={() => {
                    dismissPlaceCard(userId, data.day);
                    setPlaceVersion((v) => v + 1);
                  }}
                />
              )}
              {/* FIRST-PRAYERS: the morning the prayers first count, one quiet line above them, that day only. */}
              {open && !closedAs && data.prayers_first && tasks.some((t) => t.builtin) && (
                <p className={s.empty}>{apart ? FIRST_PRAYERS_APART_LINE : FIRST_PRAYERS_LINE}</p>
              )}
              {open && listed === 0 && (
                <p className={s.empty}>{noFirstDay ? 'Your actions show here from your first day.' : data.has_goals ? 'Nothing counts against you today.' : 'Add a goal and its daily actions show here.'}</p>
              )}
              {open && finished.length > 0 && (
                <div className={s.doneBox}>
                  <button type="button" ref={doneRef} className={s.doneLine} aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                    <span className={s.doneMark} aria-hidden="true"><Tick /></span>
                    {/* Reviewer, #830 17:14: the names were cut at 390, so only "7 done" shows; a screen reader still hears them. */}
                    {/* TICK-STILL (Reviewer, 12:30): "3 done · 1 sending" in the row's own line, which doesn't wrap, so the row keeps its
                        height; when they're sent the words go and nothing moves. A screen reader hears "3 done, 1 still sending". */}
                    {/* The screen reader hears one sentence; the line on screen is hidden from it (Reviewer, 13:26). */}
                    <span className={s.doneText}>
                      <span aria-hidden="true"><b>{finished.length} done</b>{sendingDone > 0 && ` · ${sendingDone} sending`}</span>
                      <span className={s.said}>{`${finished.length} done${sendingDone > 0 ? `, ${sendingDone} still sending` : ''} · ${doneLine}`}</span>
                    </span>
                    <span className={s.doneShow}>{showDone ? 'Hide' : 'Show'}{chevron(showDone)}</span>
                  </button>
                  {showDone && <div className={s.doneRows} data-done-rows="">{finished.map((t) => row(t))}</div>}
                </div>
              )}
              {open && groups.map((g) => (
                <section key={g.key} aria-label={g.time ? `${g.label} · ${g.time}` : g.label}>
                  <h3 className={s.groupHead}>
                    {g.label}
                    {g.room && <span className={g.time ? undefined : s.roomForTime} aria-hidden={g.time ? undefined : true}>{` · ${g.time ?? g.room}`}</span>}
                  </h3>
                  {g.tasks.map((t) => row(t))}
                </section>
              ))}
              {open && openBonus.length > 0 && (
                <section aria-label="Night">
                  <h3 className={s.groupHead}>NIGHT · RAMADAN BONUS</h3>
                  {openBonus.map((t) => row(t))}
                  <p id="bonus-note" className={s.bonusNote}>Taraweeh is a Ramadan bonus. It doesn&apos;t count toward your day.</p>
                </section>
              )}
              {/* EXCUSED-2, PAUSE-REQUEST: actions set aside today: greyed, not ticked, not in the day's total. */}
              {open && !closedAs && (data.set_aside?.length ?? 0) > 0 && (
                <section aria-label={asideTitle}>
                  <h3 className={s.groupHead}>{asideTitle.toUpperCase()}</h3>
                  <ul className={s.setAsideList}>
                    {data.set_aside!.map((t) => (
                      <li key={t.id} className={s.setAside}><span className={s.setAsideTitle}>{t.title}</span></li>
                    ))}
                  </ul>
                  <p className={s.setAsideNote}>{allPaused ? 'An admin approved this pause. These don’t count today.' : 'These don’t count today. They come back when your excused days end.'}</p>
                </section>
              )}
              {/* D-14: the five prayers are built in. Dec-38, N-32, EXCUSED-2: for sisters, one line and her excused days. */}
              {open && tasks.some((t) => t.builtin) && (
                <div className={s.salah}>
                  <div className={s.salahHead}>
                    <span className={s.salahLabel}>{!locked && profile.data && !place ? <Link to="/you/settings">Set your city to see prayer times</Link> : apart?.compulsory ? 'The five prayers don’t count towards the 80%. Leave one and the day is missed.' : apart ? 'The five prayers don’t count towards the 80%.' : 'Fajr, Dhuhr, Asr, Maghrib and Isha are built in.'}</span>
                    <HelpButton about="the five prayers">
                      They&apos;re on Today for everyone, at your city&apos;s prayer times (set your city in Settings). Tick each one when you&apos;ve prayed{apart ? '.' : ';'}
                      {apart?.compulsory ? ' They don’t count towards the 80%, but leave one unticked and the day is missed.'
                        : apart ? ' They don’t count towards the 80%.' : ' they count toward your day like any action. To make one MUST, use Settings.'}
                      {sister ? ` ${SISTER_LINE}` : ''}
                      {/* P-07: the word on the list, explained where the list is. */}
                      {tasks.some((t) => t.must) && ' Missing an action marked MUST means the day counts as missed.'}
                    </HelpButton>
                  </div>
                  {sister && !noFirstDay && <ExcusedDays state={excused ? (data.excused ?? null) : null} today={data.day} onChanged={refreshDay} />}
                </div>
              )}
              {/* EXCUSED-2: with no built-in prayers here, her excused-days row stands on its own. */}
              {open && sister && !noFirstDay && !tasks.some((t) => t.builtin) && (
                <ExcusedDays state={excused ? (data.excused ?? null) : null} today={data.day} onChanged={refreshDay} />
              )}
            </>
          )}
          {/* TICK-STILL (Reviewer, #830 27 Dec 11:13): under the actions, where it moves none of them. It comes about 5 seconds
              after a tick, when a thumb may be on its way to the next action. */}
          {waiting.size > 0 && <p className={s.waitingLine} role="status">{waitingWords(waiting.size)}</p>}
          {/* TICK-STILL: SYNC-LATER part B's lines come and go during a visit too (a tick from an earlier day reaching us), so
              they're here with it, where they move no action. */}
          {/* SYNC-LATER part B: what's still waiting from an earlier day, by day, and what reached us in this visit. */}
          {earlier.map((e) => (
            <p key={e.day} className={`${s.waitingLine} ${s.earlyBox} ${s.earlierLine}`} role="status">
              <span>{earlierWords(e.n, e.day, data.day)}</span>
              <button type="button" onClick={() => void flush()}>Try again</button>
            </p>
          ))}
          {landed.filter((l) => l.day < data.day && !earlier.some((e) => e.day === l.day)).map((l) => (
            <p key={`landed-${l.day}`} className={`${s.waitingLine} ${s.earlyBox}`} role="status">{landedWords(l, data.day)}</p>
          ))}

          {/* After closing: tomorrow, with its plan a tap away. */}
          {closedAs && listed > 0 && !preview && (
            <section className={s.tomorrow} aria-label="Tomorrow">
              <h3 className={s.groupHead}>{tomorrowTitle.toUpperCase()}</h3>
              <p className={s.tomorrowAt}>
                {fajr && <span className={s.tomorrowTime}>{fajr.slice(0, -2)}<small>{fajr.slice(-2)}</small></span>}
                <span>{plan ? `${fajr ? 'Fajr · ' : ''}${plan.length} action${plan.length === 1 ? '' : 's'}` : '\u00a0'}</span>
              </p>
              <Button block variant="secondary" aria-expanded={wholePlan} onClick={() => setWholePlan((v) => !v)}>{wholePlan ? 'Hide' : 'See'} tomorrow&apos;s plan</Button>
              {wholePlan && plan && planRows(plan)}
            </section>
          )}

          {family && (
            <Link to="/community/family" className={s.family}>
              <span className={s.familyHead}>
                <span className={s.familyName}>{familyTitle(family.name)}</span>{' '}
                <span className={s.familyCount}>{familyCountWords(onTrack, family.members.length, data.standard_pct, Boolean(apart))}</span>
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
                  // N-26: after the lock my own face says how the day ended, not "not yet" (the others close at their own lock).
                  const ended = m.me && locked && !nothingToCount
                    ? (closedAs ? (closedAs.status === 'missed' ? { status: 'missed' as const } : { status: 'onTrack' as const, word: closedAs.status === 'perfect' ? 'perfect day' : 'counted' })
                      : { status, word: 'locked' })
                    : null;
                  return (
                    // TODAY-BACK (Reviewer, 24 Dec): the old words under each face ("on track", "not yet"); the % is on the family page.
                    <StoryCircle key={m.user_id} size="sm" me={m.me && (ended?.status ?? status) !== 'onTrack'} name={m.me ? 'You' : (m.first_name ?? 'Member')} face={initials(m.first_name)}
                      status={ended?.status ?? status} word={ended && 'word' in ended ? ended.word : undefined}
                      {...(apart && !ended ? { onTrackWord: reachedWord(data.standard_pct) } : {})} />
                  );
                })}
              </span>
            </Link>
          )}
        </div>

        {/* The one card that can wait: a fee, a review (a missed day is above the list, B-02). */}
        {!missUp && nextStep}
        </div>

        {/* 07 C1 / D-15: your week, the four round buttons and the install card, after the first screen. */}
        {later && <Suspense fallback={null}><TodayMore spaceId={space.id} userId={userId ?? undefined} voiceTo={voiceTo} closed={Boolean(closedToday.data)} solo={data.solo} /></Suspense>}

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
                apartPrayer={apart && isPrayerKey(t.builtin) && !remember ? (apart.compulsory ? 'compulsory' : 'open') : null}
                onYes={() => {
                  // Confirm first, then queue (the offline queue is unchanged); the ring moves only now.
                  setConfirm(null);
                  tick(t.id, confirm.done);
                  justTicked.current = confirm.done ? null : { id: t.id, at: Date.now() };
                  // TODAY-DONE: the keyboard goes to the next open action (or the done row), and a screen reader hears
                  // "Asr done, 5 left". Unticked, it goes to the action where it now is.
                  const order = groups.flatMap((g) => g.tasks).concat(openBonus).filter((x) => x.id !== t.id && !x.done);
                  const after = order.find((x) => taskHour(x, orderHours) >= taskHour(t, orderHours)) ?? order[0];
                  const leftNow = tasks.filter((x) => !x.done && x.id !== t.id).length + (confirm.done && !t.bonus ? 1 : 0);
                  setSaid(`${nameOf(t, remember).title} ${confirm.done ? 'not done' : 'done'}, ${leftNow} left`);
                  // DONE-CLOSES (Muheez, #830 27 Dec): a ticked action is hidden at once, so ticking closes the done group
                  // (unticking inside it doesn't, so two can be put right in a row). The next open action stays where it
                  // was on the screen: the page moves up by what the group took, at once, with no animation. Every tap still
                  // counts (lib/secondTap.ts), so where the page can't move that far (near the top of a tall screen), the
                  // group stays open as before, and #945's pause and "Keep it checked" cover it.
                  const rowOf = (id: string | undefined) => (id ? listRef.current?.querySelector<HTMLElement>(`[data-task="${id}"]`) : null) ?? null;
                  const scrollerOf = (el: HTMLElement | null) => {
                    let box: HTMLElement | null = el?.parentElement ?? null;
                    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
                    return box;
                  };
                  const groupRows = listRef.current?.querySelector<HTMLElement>('[data-done-rows]');
                  const scroller = scrollerOf(listRef.current);
                  const room = scroller ? scroller.scrollTop : window.scrollY;
                  const closing = !confirm.done && showDone && room >= (groupRows?.offsetHeight ?? 0) + (rowOf(t.id)?.offsetHeight ?? 0);
                  const anchor = closing ? rowOf(after?.id) : null;
                  const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
                  if (closing) setShowDone(false);
                  window.requestAnimationFrame(() => {
                    // The page scrolls in the window on a phone and inside the app's own box on wider screens. #961's scroll
                    // first; then (c609) if a sheet has opened since (a quick second tap), the focus stays in it.
                    if (anchor?.isConnected) (scrollerOf(anchor) ?? window).scrollBy({ top: anchor.getBoundingClientRect().top - anchorTop, behavior: 'instant' });
                    if (document.querySelector('[role="dialog"]')) return;
                    const el = rowOf(confirm.done ? t.id : after?.id);
                    (el ?? doneRef.current ?? listRef.current)?.focus({ preventScroll: true });
                  });
                }}
                onNo={() => setConfirm(null)}
              />
              </Suspense>
            );
          })()}


        {!themed && prayerNote}
        {/* One sheet at a time: a promotion waits while a tick is being confirmed. */}
        {myBelt.data?.unseen && !confirm && (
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

const Tick = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
);
const Lock = () => (
  <svg className={s.lock} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

/** One action on Today: a checkbox to screen readers ("Read 2 pages of Qur'an, after Fajr"). While ticking is paused it
 *  stays readable (aria-disabled, not disabled) but shows a lock and does nothing. TODAY-BACK: the row as before #789,
 *  struck through in place once done, with the words since (MUST, "Asr time", "or Dhuhr"). */
function TaskRow({ id, title, note, target, when, time, done, tags, describedBy, paused, locked, onTick, onRetry }: {
  id: string;
  title: string;
  /** "Asr time" on an excused day, "or Dhuhr" on a Friday. */
  note?: string;
  /** GOAL-REF: the action's daily target ("15-20 mins"), under its name as the old app showed it. */
  target?: string;
  when: string;
  /** An action set for a clock time shows it under its title (the group header gives the rest). */
  time?: string;
  done: boolean;
  tags: string[];
  describedBy?: string;
  paused: boolean;
  locked: boolean;
  onTick: () => void;
  /** TICK-STORAGE: set while this tap is neither on the phone nor on the server. */
  onRetry?: () => Promise<void>;
}) {
  const inactive = paused || locked;
  const or = note?.startsWith('or ');
  const name = [or ? `${title} ${note}` : title, or ? null : note, target, when, ...tags.map((tag) => tag.toLowerCase())].filter(Boolean).join(', ');
  const row = (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={name}
      aria-describedby={describedBy}
      aria-disabled={inactive || undefined}
      data-task={id}
      className={`${s.task} ${paused ? s.taskPaused : ''}`}
      onClick={() => {
        if (!inactive) onTick();
      }}
    >
      <span className={`${s.taskTitle} ${done ? s.taskDone : ''}`} aria-hidden="true">
        <span className={s.taskName}>{title}</span>
        {/* TODAY-BACK: MUST as the old small grey word (Reviewer, 24 Dec). */}
        {tags.map((tag) => <span key={tag} className={tag === 'MUST' ? s.must : s.tag}>{tag}</span>)}
        {[note, time, target].filter(Boolean).map((line) => <span key={line} className={s.taskTime}>{line}</span>)}
      </span>
      <span className={`${s.check} ${done ? s.checkOn : ''}`} aria-hidden="true">{done ? <Tick /> : paused ? <Lock /> : null}</span>
    </button>
  );
  // TODAY-DONE (Muheez, #830 25 Dec 16:17): no ··· and no long press on Today; the time is set in Goals. Every tick is at the
  // right edge.
  const notSaved = onRetry && <NotSaved title={title} onRetry={onRetry} />;
  return <>
    {row}
    {notSaved}
  </>;
}

/** UNTICK-SAFE: how long after a tick a tap on the same row is taken as a slip (a real untick is only a moment later). */
const UNTICK_PAUSE_MS = 1500;
/** TICK-WAITING part 2: how long a tap waits before the screen says it hasn't reached us. */
const WAIT_SAY_MS = 5000;
/** "3 ticks haven't reached us yet. Keep WMT open until they do." */
/** SYNC-LATER part B: "Friday" within the last six days, "Fri 18 Dec" before that. */
const dayName = (day: string, today: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  const ago = Math.round((Date.parse(`${today}T12:00:00Z`) - d.getTime()) / 86_400_000);
  return ago <= 6
    ? d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
    : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const earlierWords = (n: number, day: string, today: string) =>
  `${n === 1 ? '1 tick' : `${n} ticks`} from ${dayName(day, today)} ${n === 1 ? 'hasn’t' : 'haven’t'} reached us yet.`;
const landedWords = (l: SentDay, today: string) =>
  `${dayName(l.day, today)}’s ${l.sent === 1 ? 'tick' : `${l.sent} ticks`} reached us.${l.status === 'met' || l.status === 'perfect' ? ' The day counts now.' : ''}`;
const waitingWords = (n: number) => `${n === 1 ? '1 tick hasn’t' : `${n} ticks haven’t`} reached us yet. Keep WMT open until they do.`;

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

/** `time` is the prayer's time today once it's known ("5:41AM"); `room` keeps its width from the start (PRAYER-STILL). */
type Grouped = { key: string; label: string; time?: string; room?: string; hour: number; tasks: DayTask[] };

/**
 * UI audit finding 21: the list grouped under small headers ("FAJR · 5:30AM", "DURING THE DAY",
 * "EVENING") instead of a left column that changes meaning every row. An action goes under the
 * prayer it follows (by its time on the day); comeback mode's focus actions come first.
 */
function groupTasks(
  tasks: DayTask[],
  { prayers, shown, labels, focus }: {
    /** The hours that order and group the list (PRAYER-STILL: chosen once). */
    prayers: PrayerHours | null;
    /** Today's own times, for the headings only, when they've arrived. */
    shown?: PrayerHours | null;
    labels: Array<{ key: PrayerKey; label: string }>;
    focus: string[];
  },
): Grouped[] {
  const hours = prayers ?? ROUGH_PRAYER_HOURS;
  const groups = new Map<string, Grouped>();
  const add = (key: string, label: string, hour: number, task: DayTask, time?: { time?: string; room?: string }) => {
    const g = groups.get(key) ?? { key, label, hour, tasks: [], ...time };
    g.hour = Math.min(g.hour, hour);
    g.tasks.push(task);
    groups.set(key, g);
  };
  for (const task of tasks) {
    const hour = taskHour(task, prayers);
    if (focus.includes(task.id)) add('focus', 'YOUR FOCUS TODAY', -1, task);
    else if (task.anchor === 'any_time' && !task.builtin) add('day', 'DURING THE DAY', hour, task);
    else if (task.anchor === 'evening' && !task.builtin) add('evening', 'EVENING', hour, task);
    else {
      // Up to an hour before Fajr (e.g. "Pray Fajr on time" at 5:20) still belongs with Fajr.
      const slot = [...labels].reverse().find((p) => hours[p.key] <= hour + 0.01)
        ?? (labels[0] && hours[labels[0].key] - hour <= 1 ? labels[0] : undefined);
      if (!slot) add('early', 'BEFORE FAJR', hour, task);
      else {
        // The heading's time fills in when today's arrive, in room kept for it, so the heading's height never changes.
        const time = shown ? formatHours(shown[slot.key]).toUpperCase() : undefined;
        const room = formatHours((prayers ?? ROUGH_PRAYER_HOURS)[slot.key]).toUpperCase();
        add(slot.key, slot.label.toUpperCase(), hours[slot.key], task, { time, room });
      }
    }
  }
  return [...groups.values()].sort((a, b) => a.hour - b.hour);
}
