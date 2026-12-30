import { useMemo } from 'react';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { lastOfMonth } from '../../lib/cardData';
import { useGoalSimLines } from '../../lib/goalSimRecord';
import { useKeepSnapshots, useSnapshots } from '../../lib/goalSnapshots';
import { useMyShareCards } from '../../lib/shareCards';
import { yearEnd } from '../../lib/simulator/change';
import { todayFor } from '../../lib/simulator/core';
import type { SimLines } from '../../lib/simulator/lines';
import { MARK, projectLine, type Projection } from '../../lib/simulator/projection';
import { useProfile } from '../../lib/you';
import { HeadingChanges } from './HeadingChanges';
import { ShareFuture } from './ShareFuture';

/**
 * GOAL-SIM 3, joined to the real pages: the simulator, Your Future Self and the month review. Loaded on its own, and only while
 * all three switches are on, so a build without them has none of it.
 */

/** Where each line is heading by the year's end, at their own pace (or their plan at 80%). What the page tracker asks about is left out. */
const headings = (found: SimLines | undefined): Projection[] | undefined =>
  found?.lines.map((line) => projectLine(line, { kind: 'own', otherwise: MARK }, found.today, yearEnd(found.today)));

/** Keeps where each goal is heading, the first time they look this month. Draws nothing. `found`: what the page has read already. */
export function KeepHeading({ found, today }: { found: SimLines | undefined; today: string }) {
  const space = useSpace();
  const auth = useAuth();
  const lines = useMemo(() => headings(found), [found]);
  useKeepSnapshots(space.id, auth.user?.id ?? null, lines, today);
  return null;
}

/** The share card's button, for someone who has share cards on. */
export function ShareHeading({ lines, today }: { lines: readonly Projection[]; today: string }) {
  const space = useSpace();
  const auth = useAuth();
  const cards = useMyShareCards(space.id, auth.user?.id);
  return cards.on ? <ShareFuture lines={lines} today={today} worshipHidden={cards.worship_hidden} /> : null;
}

/**
 * "Where you're heading" at the foot of the month review. This month is worked out as of today; a month that has ended, as of
 * its last day, and only when something was kept in it. It says nothing while it loads or if it can't be read: the review is whole without it.
 */
export function MonthHeading({ month }: { month: string }) {
  const space = useSpace();
  const auth = useAuth();
  const user = auth.user?.id ?? null;
  const profile = useProfile(user);
  const today = todayFor(new Date(), profile.data?.time_zone);
  const last = lastOfMonth(month);
  const past = last < today;
  const wanted = !profile.isLoading && month <= today;
  const kept = useSnapshots(space.id, user, month, wanted);
  const found = useGoalSimLines(space.id, user, past ? last : today, wanted && (!past || Boolean(kept.data?.length)), month);
  const lines = useMemo(() => headings(found.data), [found.data]);
  useKeepSnapshots(space.id, user, past ? undefined : lines, today);
  if (!wanted || !lines || !kept.data || (past && !kept.data.length)) return null;
  return <HeadingChanges lines={lines} snapshots={kept.data} />;
}
