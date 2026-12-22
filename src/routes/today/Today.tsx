import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { InstallCard } from '../../app/InstallCard';
import { LoadError, Button, ButtonLink, HelpButton, ScreenSkeleton, StoryCircle, storyStatus, TabHeader, skyEnd, useThemed } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { markBeltSeen, myBeltKey, shownBelt, useMyBelt } from '../../lib/belts';
import { familyTitle, initials } from '../../lib/families';
import { useAfterPaint } from '../../lib/afterPaint';
import { useClosedToday } from '../../lib/journal';
import { missCard, useMyMissItems } from '../../lib/missed';
import { useSleptOff } from '../../lib/sleptOff';
import { SleptOffButton } from '../grace/SleptOffButton';
import { QUIET_DAYS, useFamilySpace } from '../../lib/familySpace';
import { monthLabel, reviewMonthFor, useMonthRecap } from '../../lib/monthReview';
import { isPaymentsConfigured, naira, useMembershipNowRead } from '../../lib/membership';
import { blockedNotice, fetchOverdue, overdueCard, overdueKey, useMyOverdue } from '../../lib/overdue';
import { useOnboarding, welcomeProgress } from '../../lib/onboarding';
import { hadFullWeek, useMyFirstDay, useWeeklyStory } from '../../lib/weeklyStory';
import { useShareCard } from '../../components/useShareCard';
import { addDays, myDays } from '../../lib/cardData';
import { STREAK_MILESTONES, perfectDayCard, streakCard } from '../../lib/shareCard';
import { anyWaiting, flushTicks, onTicksElsewhere, pendingFor, queueTick, unsavedFor, type PendingTick } from '../../lib/ticks';
import { holdUpdates } from '../../app/appUpdate';
import { clockIn, hoursIn, missedLine, myDayKey, score, taskHour, taskWhen, useMustRule, useMyDay, useMyTomorrow, type DayTask, type MyDay, type PrayerHours, liveXp } from '../../lib/today';
import { formatHours } from '../../lib/time';
import { inZone, prayersFor, toHours, usePrayerTimes, type PrayerKey, type PrayerTimes } from '../../lib/prayer';
import { usePrayerPlace } from '../../lib/prayerLocation';
import { WatchHow } from '../../components/HowTo';
import type { HowToId } from '../../lib/howto';
import { UseMyLocation } from '../../components/UseMyLocation';
import { useProfile } from '../../lib/you';
import { BeltSheet } from './BeltSheet';
import { DayArc } from './DayArc';
import { TickSheet } from './TickSheet';
import { PlaceActionsCard } from './PlaceActionsCard';
import { BuddyCard } from './BuddyCard';
import { ExcusedDays } from './ExcusedDays';
import { addDays as addDay, clearLegacyExcused, readLegacyExcused, startExcused } from '../../lib/excused';
import { buddyAction, myBuddy, useBuddyNoteForMe } from '../../lib/buddy';
import { ActionTimeSheet } from '../../components/ActionTimeSheet';
import { dismissPlaceCard, readPlaceState, savePlaceCard, setActionTime, showPlaceCard } from '../../lib/actionTime';
import { useTaskTargets } from '../../lib/actionTarget';
import type { Anchor } from '../../lib/goals';
import s from './Today.module.css';
import { useUnreadCount } from '../../lib/inbox';

/**
 * Today (07 C1, C2; canvas "Today (chosen)"): the day as an arc with the percentage, streak, XP
 * and belt; the one card; quick actions; today's actions to tick; the Buddy Family. Ticks go to a
 * durable queue first (lib/ticks), so the ring moves at once and a tick survives a refresh or a
 * lost connection. The database is the referee for the lock (D-03).
 */

const fmt = (n: number) => n.toLocaleString('en-GB');
const dayTitle = (day: string, weekday: 'long' | 'short' = 'long') =>
  new Intl.DateTimeFormat('en-GB', { weekday, day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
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
const SALAH_NOTE_KEY = 'wmt.salah-note-seen';
function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function writeFlag(key: string, on: boolean) {
  try {
    if (on) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    // Storage blocked: it lasts until the page reloads.
  }
}
const SISTER_LINE = 'Not praying these days? Remember Allaah at this time and tick it.';

// D-16: where the prayers sit on the arc before the member has set a city (labels only, no times).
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
type Card = { id: string; text: string; action?: { label: string; to?: string; onClick?: () => void }; howto?: HowToId };

export function Component() {
  const themed = useThemed();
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
  const [noteSeen, setNoteSeen] = useState(() => readFlag(SALAH_NOTE_KEY));
  // G-17: the member's prayer times for the day, when they've set a city. SALAH-LOC: or chosen "Use my location".
  const place = usePrayerPlace(profile.data, userId);
  const prayerTimes = usePrayerTimes(place, query.data?.day ?? null);
  // G-17 (audit, 6 Dec): on the member's own clock, which the arc uses.
  const pt = prayerTimes.data && query.data ? inZone(prayerTimes.data, query.data.time_zone) : prayerTimes.data;
  const zoneMismatch = prayerTimes.data?.tz && query.data && prayerTimes.data.tz !== query.data.time_zone ? prayerTimes.data.tz : null;
  const prayers = pt ? hoursOf(pt) : null;
  // D-16: a day with no actions previews tomorrow (its actions with times, a welcome on the first day).
  const emptyDay = Boolean(query.data && query.data.tasks.length === 0 && !query.data.day_off);
  const tomorrow = useMyTomorrow(space.id, userId, emptyDay);
  const tmr = emptyDay ? tomorrow.data : undefined;
  const tmrRaw = usePrayerTimes(place, tmr?.day ?? null).data;
  const tmrTimes = tmrRaw && query.data ? inZone(tmrRaw, query.data.time_zone) : tmrRaw;
  const tmrPrayers = tmrTimes ? hoursOf(tmrTimes) : null;
  const data = query.data;
  const week = useWeeklyStory(space.id, userId ?? undefined, later);
  const firstDay = useMyFirstDay(space.id, userId ?? undefined, Boolean(week.data));
  const now = useServerNow(data, query.dataUpdatedAt || Date.now());
  // Evening close (C4): only from 8pm does Today ask whether she has closed the day.
  const evening = Boolean(data) && hoursIn(data!.time_zone, new Date(now), data!.day) >= 20;
  const closedToday = useClosedToday(space.id, userId, data?.day ?? null, evening);
  const [, setVersion] = useState(0);
  const [open, setOpen] = useState(true);
  const [hidden, setHidden] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const { share, sheet: cardSheet } = useShareCard();
  // D-17 (Dec-39): the action waiting for "Yes" before it's ticked or unticked.
  const [confirm, setConfirm] = useState<{ id: string; done: boolean } | null>(null);
  // PLACE-ACTIONS: the action whose "When do you usually do this?" sheet is open, and the card's local state.
  const [timeFor, setTimeFor] = useState<string | null>(null);
  const [, setPlaceVersion] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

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
  if (!data || (tomorrow.isLoading && tomorrow.failureCount === 0)) {
    return (
      <>
        <TabHeader logo title="Today" unread={unread} initials={initials(profile.data?.first_name ?? null)} />
        <div className={s.body}>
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
  const preview =
    total === 0 && tmr && tmr.tasks.length > 0
      ? [...tmr.tasks].sort((a, b) => taskHour(a, tmrPrayers) - taskHour(b, tmrPrayers) || a.title.localeCompare(b.title))
      : null;
  const previewSalah = Boolean(preview?.some((t) => t.builtin));
  const showPlan = () => {
    setOpen(true);
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  function tick(taskId: string, isDone: boolean) {
    if (!userId || !data || locked || blocked) return;
    setNotice(null);
    queueTick({ userId, taskId, day: data.day, done: !isDone });
    setVersion((v) => v + 1);
    void flush();
  }

  let subline: string;
  // FIRST-NIGHT (#27, 22 Dec): a day with no actions has no result to wait for. After the lock it reads as before it,
  // so someone who joins at 11:20pm sees tomorrow's plan, not "Your result comes in a few minutes".
  const nothingToCount = total === 0 && !data.result;
  if (locked && !nothingToCount) {
    const r = data.result?.status;
    subline =
      r === 'perfect' ? 'Perfect day · +20 XP · +3 coins'
      : r === 'met' ? 'The day counted · +10 XP · +1 coin'
      : r === 'missed' && data.result ? missedLine(data.result, data.standard_pct)
      : r === 'leave' ? 'A leave day. Your streak is safe.'
      : r === 'free' ? 'A free day for everyone.'
      : `Locked at ${lockLabel}. Your result comes in a few minutes.`;
  } else if (data.day_off) {
    subline =
      data.day_off === 'leave'
        ? 'A leave day. Nothing counts today; your streak is safe.'
        : data.day_off === 'free'
          ? 'A free day for everyone. Nothing counts today.'
          : "You're paused. Nothing counts until your pause ends.";
  } else if (total === 0) {
    subline = preview
      ? `action${preview.length === 1 ? '' : 's'} tomorrow`
      : data.has_goals
        ? 'Your actions start tomorrow.'
        : 'No actions today yet.';
  } else if (sc.perfect) {
    subline = 'Perfect day · +20 XP';
  } else if (sc.met) {
    subline = 'The day counts · +10 XP';
  } else if (mustOnly) {
    subline = `of today · tick your MUST ${mustWords} for the day to count`;
  } else {
    subline = `of today · ${sc.need} more for ${data.standard_pct}%`;
  }

  // The one card (C2): the highest-priority item wins: blocked ticking and missed-day items (D-05)
  // first, then the lock, the month plan, a first goal. Family and the first-10-days checklist join
  // with D-13 and D-11.
  const cards: Card[] = [];
  const miss = missCard(missItems.data ?? [], data.time_zone, now);
  // D-15: the Voice note quick action opens the next open voice-note item, or the recorder.
  const nextVoice = (missItems.data ?? [])
    .filter((i) => i.status === 'open' && i.kind !== 'donation')
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))[0];
  const voiceTo = nextVoice ? `/today/item/${nextVoice.id}` : '/today/close';
  // PAY-04: past the grace, the unpaid fee blocks ticking too (DEC-21).
  const sub = membership?.subscription;
  const feeDue = Boolean(sub && (sub.status === 'past_due' || sub.status === 'blocked'));
  const feeOverdue = Boolean(sub && (sub.status === 'blocked' || (sub.status === 'past_due' && sub.grace_ends_at && Date.parse(sub.grace_ends_at) <= now)));
  // OVERDUE-UX: the server's reading wins; only if it can't be read does Today work it out itself.
  const owed = overdue.data;
  const blocked = owed ? owed.length > 0 : Boolean(miss?.blocked) || feeOverdue;
  const owedCard = owed && owed.length ? overdueCard(owed, data.time_zone, isPaymentsConfigured) : null;
  if (owedCard) {
    cards.push({ id: 'overdue', text: owedCard.text, action: owedCard.action ?? undefined, howto: owed?.[0]?.kind === 'membership_fee' ? undefined : '04-missed-a-day' });
  }
  if (miss) cards.push({ id: `miss:${miss.to}`, text: miss.text, action: { label: miss.label, to: miss.to }, howto: '04-missed-a-day' });
  // D-21: while this month's voucher is there, the card for my own missed day offers "I slept off".
  const ownMiss = (missItems.data ?? []).find((i) => i.status === 'open' && i.member_id === userId && miss?.to === `/today/item/${i.id}`);
  // OVERDUE-UX: or, when the server names my own overdue day first, that day.
  const ownOwed = owed?.[0] && owed[0].status === 'open' && (owed[0].kind === 'reflection_note' || owed[0].kind === 'donation') ? owed[0] : null;
  const ownDay = ownOwed?.day ?? ownMiss?.day ?? null;
  const sleptOffDay = ownDay && sleptOff.data?.enabled && sleptOff.data.available ? ownDay : null;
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
          : membership?.card
            ? `Your membership payment didn't go through. Renew${by ? ` by ${by}` : ''} to keep ticking.`
            : // PAY-BETA-3: no saved card, so nothing was tried: it's simply due.
              `Your membership is due. Pay${fee ? ` ${fee}` : ''}${by ? ` by ${by}` : ''} to keep ticking.`,
      action: { label: afterTrial ? 'Pay' : 'Renew', to: '/you/membership' },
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
        : `Your free trial ends ${shortDate(sub.trial_ends_at)}. Pay${fee ? ` ${fee}` : ''} to keep going; your membership then renews on the day you pay.`,
      action: { label: sub.under_notice ? 'Choose' : 'Pay', to: '/you/membership' },
    });
  }
  // D-16: the welcome, on a new member's empty first day. The only place that says "starts tomorrow".
  if (preview && tmr?.first_day && (!locked || nothingToCount)) {
    const first = profile.data?.first_name;
    cards.push({
      id: 'first-day',
      text: `Welcome${first ? `, ${first}` : ''}. Your first day starts tomorrow${preview.some((t) => t.builtin === 'fajr') ? ' at Fajr' : ''}.`,
      action: { label: "See tomorrow's plan", onClick: showPlan },
      howto: '02-today',
    });
  }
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
    cards.push({ id: 'plan', text: `Plan ${m}: keep, change or drop your goals by noon on the 1st.`, action: { label: `Plan ${m}`, to: '/goals/plan' } });
  }
  if (!data.has_goals) {
    cards.push({ id: 'goal', text: `Set your first goal for ${monthName(data.day)}. Its actions start tomorrow.`, action: { label: 'Add a goal', to: '/goals/new' } });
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
  if (reviewMonth && monthRecap.data && !monthRecap.data.review) {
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
    cards.push({ id: 'share-perfect', text: 'Perfect day, alhamdulillah. Share it?', action: { label: 'Share', onClick: () => share(perfectDayCard(data.day, done || total, { streak: data.stats.streak, xp: data.stats.xp })) } });
  }
  if (STREAK_MILESTONES.includes(data.stats.streak)) {
    cards.push({
      id: `share-streak-${data.stats.streak}`,
      text: `${data.stats.streak} days in a row. Share it?`,
      action: { label: 'Share', onClick: () => share(async () => {
        const { streak, xp, best_streak: best } = data.stats;
        // Twice the streak reaches its first day, with the days off in between.
        return streakCard(streak, await myDays(space.id, userId, addDays(data.day, -2 * streak - 14), data.day), { xp, best });
      }) },
    });
  }
  // Last: the first-10-days checklist (D-11), until it's done.
  if (onboarding.data !== undefined && !onboarding.data?.completed_at) {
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
  const card = cards.find((c) => (blocked && wayBack(c)) || !hidden.includes(c.id));
  const urgent = Boolean(card && blocked && wayBack(card));
  // On her first day the welcome comes right under the dial: it says what the screen is, so she reads it first.
  const welcoming = card?.id === 'first-day';
  const nextStep = card && !urgent && (
    <section className={s.card} aria-label="Next step">
      <p className={s.cardText}>{card.text}</p>
      <div className={s.cardActions}>
        {card.action?.to ? (
          <ButtonLink variant="secondary" to={card.action.to}>{card.action.label}</ButtonLink>
        ) : card.action ? (
          <Button variant="secondary" onClick={card.action.onClick}>{card.action.label}</Button>
        ) : null}
        {sleptOffDay && card.id.startsWith('miss:') && userId && (
          <SleptOffButton spaceId={space.id} userId={userId} day={sleptOffDay} to={`slept-off/${sleptOffDay}`} />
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

  const status = locked && !nothingToCount
    ? 'Locked'
    : data.day_off
      ? { leave: 'Leave day', free: 'Free day', paused: 'Paused' }[data.day_off]
      : total === 0
        ? null
        : sc.met
          ? 'On track'
          : mustOnly
            ? 'MUST open'
            : `${sc.need} to go`;
  const family = data.family;
  const visible = family?.members.filter((m) => m.pct !== null) ?? [];
  const onTrack = visible.filter((m) => (m.pct ?? 0) >= data.standard_pct).length;

  return (
    <>
      <TabHeader
        logo
        title="Today"
        unread={unread}
        initials={initials(profile.data?.first_name ?? null)}
        subline={
          <>
            {/* The logo takes some of the line in Dawn and Dusk. */}
            {dayTitle(data.day, themed ? 'short' : 'long')}
            {status && (
              <>
                {' · '}
                <span className={sc.met && !locked ? s.statusOk : s.status}>{status}</span>
              </>
            )}
          </>
        }
      />
      <div className={s.body}>
        <section data-sky-end="" ref={skyEnd} className={s.hero} aria-label={`Your day from 5am to the ${lockLabel} lock`}>
          {preview ? (
            // D-16: tomorrow on the arc: its actions as open dots and the five prayers, timed once a city is set.
            <DayArc
              startHour={tmrPrayers ? Math.min(tmrPrayers.fajr, 5.5) : 5}
              prayers={
                tmrTimes
                  ? prayersFor(tmr?.day).map((p) => ({ label: p.label, hour: toHours(tmrTimes[p.key]), time: tmrTimes[p.key] }))
                  : previewSalah
                    ? prayersFor(tmr?.day).map((p) => ({ label: p.label, hour: ROUGH_PRAYER_HOURS[p.key], time: '' }))
                    : []
              }
              endHour={hoursIn(data.time_zone, new Date(lockAt), data.day)}
              nowHour={tmrPrayers ? Math.min(tmrPrayers.fajr, 5.5) : 5}
              tasks={preview.map((t) => ({ hour: taskHour(t, tmrPrayers), done: false }))}
              pct={preview.length}
              unit=""
              subline={subline}
              lockLabel={lockLabel}
            />
          ) : (
            <DayArc
              startHour={prayers ? Math.min(prayers.fajr, 5.5) : 5}
              prayers={pt ? prayersFor(data.day).map((p) => ({ label: p.label, hour: toHours(pt[p.key]), time: pt[p.key] })) : []}
              endHour={hoursIn(data.time_zone, new Date(lockAt), data.day)}
              nowHour={hoursIn(data.time_zone, new Date(now), data.day)}
              tasks={[...tasks, ...bonus].map((t) => ({ hour: taskHour(t, prayers), done: t.done }))}
              pct={sc.pct}
              subline={subline}
              lockLabel={lockLabel}
            />
          )}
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
        </section>

        {welcoming && nextStep}

        {/* MY-BUDDY: right under the day, so a member always sees who their buddy is and what's due. */}
        <BuddyCard buddy={buddy} action={buddy ? buddyAction(buddy, missItems.data ?? [], noteForMe.data ?? null, data.time_zone, now) : null} />

        {notice && (
          <p className={s.notice} role="alert">
            {notice}
          </p>
        )}

        {/* B-01: a deadline or the fee can't go unsaid because its read failed. Not "nothing owed": we don't know. */}
        {(notLoaded(missItems) || notLoaded(membershipRead)) && (
          <LoadError
            what={notLoaded(missItems) && notLoaded(membershipRead) ? 'your missed days or your membership' : notLoaded(missItems) ? 'your missed days' : 'your membership'}
            reads={[missItems, membershipRead]} />
        )}

        {/* UI audit finding 1: the list comes straight after the hero. The only ink button on the
            screen is the way back to ticking, as one slim alert right above the list. */}
        {card && urgent && (
          <section className={s.alert} aria-label="Ticking is paused">
            <p className={s.alertText}>{card.text}</p>
            {card.action && <ButtonLink to={card.action.to ?? '/today'}>{card.action.label}</ButtonLink>}
            {sleptOffDay && (card.id.startsWith('miss:') || card.id === 'overdue') && userId && (
              <SleptOffButton spaceId={space.id} userId={userId} day={sleptOffDay} to={`slept-off/${sleptOffDay}`} variant="secondary" />
            )}
            {card.howto && <WatchHow id={card.howto} />}
          </section>
        )}


        <div className={s.list} ref={listRef}>
          {preview && tmr ? (
            // D-16: tomorrow's plan on an empty day, with times; nothing to tick until tomorrow.
            <>
              <button type="button" className={s.listHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <span style={{ flex: 1 }}>
                  <span className={s.listTitle}>Tomorrow&apos;s plan</span>
                  <span className={s.listSub}>
                    {preview.length} action{preview.length === 1 ? '' : 's'} · {dayTitle(tmr.day)}
                  </span>
                </span>
                <svg className={`${s.chev} ${open ? s.chevOpen : ''}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
              {open && (
                <ul className={s.plan} aria-label="Tomorrow's actions">
                  {preview.map((t) => (
                    <li key={t.id} className={s.task}>
                      <span className={s.taskWhen}>{taskWhen(t, tmrPrayers)}</span>
                      <span className={s.taskTitle}>
                        {t.builtin && sister && excused ? `Remember Allaah · ${t.title} time` : t.title}
                        {t.must && <span className={s.must}>MUST</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {/* SALAH-LOC: a gentle prompt, only inside the open Salah list and only with no city or location set. */}
              {open && previewSalah && !place && (
                <div className={s.locationPrompt}>
                  <p className={s.locationPromptText}>See prayer times on your day</p>
                  {userId && <UseMyLocation userId={userId} method={profile.data?.prayer_method ?? 3} day={data.day} />}
                  <Link to="/you/settings" className={s.cityPrompt}>
                    <span>Or add your city</span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </Link>
                </div>
              )}
            </>
          ) : (
          <>
          <button type="button" className={s.listHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <span style={{ flex: 1 }}>
              <span className={s.listTitle}>Today&apos;s actions</span>
              <span className={s.listSub}>
                {done} of {total} done ·{' '}
                {locked ? `locked at ${lockLabel}` : blocked ? ((owed ? owed[0]?.kind === 'membership_fee' : feeOverdue && !miss?.blocked) ? 'paused until your membership is renewed' : 'paused until your overdue item is done') : minsLeft <= 60 ? `locks in ${minsLeft} min` : `locks ${lockLabel}`}
              </span>
            </span>
            {/* TH-01: the designs' progress ring, in Dawn and Dusk (the line above says the same in words). */}
            <svg className={s.listRing} width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" className={s.listRingTrack} />
              <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" strokeLinecap="round" className={s.listRingFill}
                pathLength={100} strokeDasharray={`${total ? Math.round((done / total) * 100) : 0} 100`} transform="rotate(-90 20 20)" />
              {total > 0 && done === total && <path d="M13 20.5l4.5 4.5L27 15.5" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={s.listRingFill} />}
            </svg>
            <svg className={`${s.chev} ${open ? s.chevOpen : ''}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
          {open && placeOpen && userId && (
            <PlaceActionsCard
              actions={anyTime.map((t) => ({ id: t.id, title: t.title }))}
              onSave={savePlaces}
              onNotNow={() => {
                dismissPlaceCard(userId, data.day);
                setPlaceVersion((v) => v + 1);
              }}
            />
          )}
          {open &&
            (total === 0 ? (
              <p className={s.empty}>
                {data.has_goals ? 'Nothing counts against you today.' : 'Add a goal and its daily actions show here.'}
              </p>
            ) : (
              groupTasks(tasks, { prayers, labels: prayersFor(data.day), focus: data.focus ?? [] }).map((g) => (
                <section key={g.key} aria-label={g.label}>
                  <h3 className={s.groupHead}>{g.label}</h3>
                  {g.tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      title={t.builtin && sister && excused ? `Remember Allaah · ${t.title} time` : t.title}
                      target={t.builtin ? undefined : targets.data?.get(t.id)}
                      when={taskWhen(t, prayers)}
                      time={t.anchor === 'at_time' && !t.builtin ? taskWhen(t, prayers) : undefined}
                      done={t.done}
                      tags={[...(t.must ? ['MUST'] : []), ...(data.focus?.includes(t.id) ? ['FOCUS'] : [])]}
                      paused={blocked && !locked}
                      locked={locked}
                      onTick={() => setConfirm({ id: t.id, done: t.done })}
                      onRetry={unsaved.has(t.id) ? flush : undefined}
                      onMore={t.builtin ? undefined : () => setTimeFor(t.id)}
                    />
                  ))}
                </section>
              ))
            ))}
          {open && bonus.length > 0 && (
            <section aria-label="Night">
              <h3 className={s.groupHead}>NIGHT · RAMADAN BONUS</h3>
              {bonus.map((t) => (
                <TaskRow
                  key={t.id}
                  title={sister && excused ? `Remember Allaah · ${t.title} time` : t.title}
                  when={taskWhen(t, prayers)}
                  done={t.done}
                  tags={['BONUS']}
                  describedBy="bonus-note"
                  paused={blocked && !locked}
                  locked={locked}
                  onTick={() => setConfirm({ id: t.id, done: t.done })}
                  onRetry={unsaved.has(t.id) ? flush : undefined}
                />
              ))}
            </section>
          )}
          {/* EXCUSED-2: her excused-days actions, set aside today: greyed, not ticked, not in the day's total.
              PAUSE-REQUEST: the actions an approved partial pause sets aside sit here too. */}
          {open && (data.set_aside?.length ?? 0) > 0 && (() => {
            const allPaused = data.set_aside!.every((t) => t.why === 'paused');
            const heading = allPaused ? 'Paused today' : data.set_aside!.some((t) => t.why === 'paused') ? 'Set aside today' : 'Set aside for excused days';
            return (
              <section aria-label={heading}>
                <h3 className={s.groupHead}>{heading.toUpperCase()}</h3>
                <ul className={s.setAsideList}>
                  {data.set_aside!.map((t) => (
                    <li key={t.id} className={s.setAside}>
                      <span className={s.setAsideTitle}>{t.title}</span>
                      <span className={s.setAsideNote}>{t.why === 'paused' ? 'Paused: an admin approved it' : 'Set aside for excused days'}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })()}
          {/* EXCUSED-2: with no built-in prayers here, her excused-days row stands on its own. */}
          {open && sister && !tasks.some((t) => t.builtin) && (
            <ExcusedDays state={data.excused ?? null} today={data.day} onChanged={refreshDay} />
          )}
          {open && bonus.length > 0 && (
            <p id="bonus-note" className={s.bonusNote}>
              Taraweeh is a Ramadan bonus. It doesn&apos;t count toward your day.
            </p>
          )}

          {/* D-14: the five prayers are built in. Dec-38: for sisters, a gentle line; EXCUSED-2: and her excused days, on her account. */}
          {open && tasks.some((t) => t.builtin) && (
            <div className={s.salah}>
              {sister && !noteSeen && (
                <p className={s.salahNote}>
                  {SISTER_LINE}{' '}
                  <button
                    type="button"
                    className={s.salahGotIt}
                    onClick={() => {
                      writeFlag(SALAH_NOTE_KEY, true);
                      setNoteSeen(true);
                    }}
                  >
                    Got it
                  </button>
                </p>
              )}
              <div className={s.salahHead}>
                <span className={s.salahLabel}>Fajr, Dhuhr, Asr, Maghrib and Isha are built in.</span>
                <HelpButton about="the built-in prayers">
                  They&apos;re on Today for everyone, at your city&apos;s prayer times (set your city in Settings). Tick each one when you&apos;ve prayed;
                  they count toward your day like any action. To make one MUST, use Settings.
                  {sister ? ` ${SISTER_LINE}` : ''}
                </HelpButton>
              </div>
              {sister && <ExcusedDays state={data.excused ?? null} today={data.day} onChanged={refreshDay} />}
            </div>
          )}
          </>
          )}

          {!family && tmr?.first_day && (
            <p className={s.familySoon}>Your family is coming within 24 hours. You&apos;ll see them here.</p>
          )}
          {family && (
            <Link to="/community/family" className={s.family}>
              <div className={s.familyHead}>
                <span className={s.familyName}>{familyTitle(family.name)}</span>{' '}
                <span className={s.familyCount}>
                  {onTrack} of {family.members.length} on track
                </span>
              </div>
              <div className={s.circles}>
                {family.members.slice(0, 5).map((m) => (
                  <StoryCircle
                    key={m.user_id}
                    size="sm"
                    me={m.me}
                    name={m.me ? 'You' : (m.first_name ?? 'Member')}
                    face={initials(m.first_name)}
                    status={storyStatus({
                      pct: m.pct,
                      target: data.standard_pct,
                      quietDays: m.me ? 0 : familyLive.data?.members.find((x) => x.user_id === m.user_id)?.quiet_days,
                      quietAfter: QUIET_DAYS,
                    })}
                  />
                ))}
              </div>
            </Link>
          )}
        </div>

        {/* Everything else waits under the list: the next step (no ink button), the week, quick actions. */}
        {!welcoming && nextStep}

        {/* QA-1e: not before she's had a full week. */}
        {week.data && hadFullWeek(week.data, firstDay.data) && (
          <Link to="/today/week" className={s.weekRow}>
            <span>
              <span className={s.weekTitle}>Your week is ready</span>
              {week.data.average !== null && <span className={s.weekSub}>{week.data.average}% average</span>}
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </Link>
        )}

        {/* 07 C1 / D-15: the four quick actions (Voice note, Muhasabah, Family, Qur'an), under the list. */}
        <nav className={s.quick} aria-label="Quick actions">
          <Link to={voiceTo} className={s.quickItem}>
            <span className={s.quickIcon}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </span>
            Voice note
          </Link>
          <Link to="/today/close" className={s.quickItem}>
            <span className={s.quickIcon}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 3h11a3 3 0 0 1 3 3v15H8a3 3 0 0 1-3-3zM5 18a3 3 0 0 1 3-3h11M9 7h6" />
              </svg>
            </span>
            <span>Close your day<span className={s.quickSub}>Muhasabah</span></span>
          </Link>
          <Link to="/community/family" className={s.quickItem}>
            <span className={s.quickIcon}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M17 11.5a2.5 2.5 0 1 0 0-5M16 14.6c2.8-.3 5 1.3 5.5 4.4" />
              </svg>
            </span>
            Family
          </Link>
          <Link to="/grow/quran/read?from=today" className={s.quickItem}>
            <span className={s.quickIcon}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z" />
              </svg>
            </span>
            Qur&apos;an
          </Link>
        </nav>

        <InstallCard />

        {confirm &&
          (() => {
            const t = tasks.find((x) => x.id === confirm.id) ?? bonus.find((x) => x.id === confirm.id);
            if (!t) return null;
            return (
              <TickSheet
                mode={confirm.done ? 'untick' : 'tick'}
                title={t.title}
                excusedPrayer={t.builtin && sister && excused ? t.title : null}
                onYes={() => {
                  // Confirm first, then queue (the offline queue is unchanged); the ring moves only now.
                  setConfirm(null);
                  tick(t.id, confirm.done);
                }}
                onNo={() => setConfirm(null)}
              />
            );
          })()}

        {timeFor &&
          (() => {
            const t = tasks.find((x) => x.id === timeFor);
            if (!t) return null;
            return (
              <ActionTimeSheet
                title={t.title}
                anchor={t.anchor}
                atTime={t.at_time}
                onSave={(anchor, atTime) => saveTime(t.id, anchor, atTime)}
                onClose={() => setTimeFor(null)}
              />
            );
          })()}

        {/* One sheet at a time: a promotion waits while a tick is being confirmed. */}
        {myBelt.data?.unseen && !confirm && !timeFor && (
          <BeltSheet
            belt={myBelt.data.unseen.belt}
            me={{ spaceId: space.id, userId, day: data.day, xp: data.stats.xp }}
            onDone={() => {
              const seen = myBelt.data?.unseen?.belt;
              if (userId) queryClient.setQueryData(myBeltKey(space.id, userId), { ...myBelt.data, unseen: null });
              if (seen) void markBeltSeen(space.id, seen).catch(() => undefined);
            }}
          />
        )}
        {cardSheet}
      </div>
    </>
  );
}

/** One action on Today: a checkbox to screen readers ("Read 2 pages of Qur'an, after Fajr"). While
 *  ticking is paused it stays readable (aria-disabled, not disabled) but shows a lock and does nothing. */
function TaskRow({ title, target, when, time, done, tags, describedBy, paused, locked, onTick, onRetry, onMore }: {
  title: string;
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
  /** PLACE-ACTIONS: "When do you usually do this?" (··· or a long press); not for the built-in prayers. */
  onMore?: () => void;
}) {
  const inactive = paused || locked;
  const name = [title, target, when, ...tags.map((tag) => tag.toLowerCase())].filter(Boolean).join(', ');
  const press = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false });
  const stopPress = () => {
    if (press.current.timer !== null) window.clearTimeout(press.current.timer);
    press.current.timer = null;
  };
  const row = (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={name}
      aria-describedby={describedBy}
      aria-disabled={inactive || undefined}
      className={`${s.task} ${paused ? s.taskPaused : ''}`}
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
        {title}
        {tags.map((tag) => <span key={tag} className={s.must}>{tag}</span>)}
        {time && <span className={s.taskTime}>{time}</span>}
        {target && <span className={s.taskTarget}>{target}</span>}
      </span>
      <span className={`${s.check} ${done ? s.checkOn : ''}`} aria-hidden="true">
        {done ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        ) : paused ? (
          <svg className={s.lock} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        ) : null}
      </span>
    </button>
  );
  // Muheez, 19 Dec: rows with no menu (the built-in prayers) keep the menu's space, so every tick lines up.
  const notSaved = onRetry && <NotSaved title={title} onRetry={onRetry} />;
  if (!onMore) return <>
    <div className={s.taskWrap}>{row}<span className={s.taskSpacer} aria-hidden="true" /></div>
    {notSaved}
  </>;
  return <>
    <div className={s.taskWrap}>
      {row}
      <button type="button" className={s.taskMore} aria-label={`When do you usually do ${title}?`} onClick={onMore}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" />
        </svg>
      </button>
    </div>
    {notSaved}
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

type Grouped = { key: string; label: string; hour: number; tasks: DayTask[] };

/**
 * UI audit finding 21: the list grouped under small headers ("FAJR · 5:30AM", "DURING THE DAY",
 * "EVENING") instead of a left column that changes meaning every row. An action goes under the
 * prayer it follows (by its time on the day); comeback mode's focus actions come first.
 */
function groupTasks(
  tasks: DayTask[],
  { prayers, labels, focus }: { prayers: PrayerHours | null; labels: Array<{ key: PrayerKey; label: string }>; focus: string[] },
): Grouped[] {
  const hours = prayers ?? ROUGH_PRAYER_HOURS;
  const groups = new Map<string, Grouped>();
  const add = (key: string, label: string, hour: number, task: DayTask) => {
    const g = groups.get(key) ?? { key, label, hour, tasks: [] };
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
        const at = prayers ? ` · ${formatHours(prayers[slot.key]).toUpperCase()}` : '';
        add(slot.key, `${slot.label.toUpperCase()}${at}`, hours[slot.key], task);
      }
    }
  }
  return [...groups.values()].sort((a, b) => a.hour - b.hour);
}
