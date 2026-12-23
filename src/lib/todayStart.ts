import { useEffect, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { taskTargetsKey } from './actionTarget';
import { myBeltKey, type MyBelt } from './belts';
import { unreadKey } from './inbox';
import { onboardingKey, type Onboarding } from './onboardingState';
import { overdueKey, type OverdueItem } from './overdue';
import { prayerLocationKey, type PrayerLocation } from './prayerLocation';
import { mySpacesKey, type MySpace } from './spaces';
import { startPending, startUsed, type StartAnswer } from './startRead';
import { mustRuleKey, myDayKey, type MyDay } from './today';
import { profileKey, type Profile } from './you';

/**
 * TODAY-FAST: what the first read (startRead.ts) brings. It goes into the query cache under the keys the screens already
 * read, so they find it there instead of asking one after the other. From then on each is refreshed by itself.
 */
export type TodayStart = {
  spaces: MySpace[];
  /** The Space the rest is for; null when she has none (or none at this address). */
  space_id: string | null;
  profile: Profile | null;
  location: PrayerLocation | null;
  unread: number;
  /** From here on: only for a Space that is open (MT-05). */
  onboarding?: Onboarding | null;
  day?: MyDay;
  must_rule?: boolean | null;
  belt?: MyBelt;
  overdue?: OverdueItem[];
  targets?: Record<string, string>;
};

/** Puts the answer where the screens look for it, dated when it arrived (Today's clock counts from that). */
export function fillFromStart(client: QueryClient, { userId, start: answer, at }: StartAnswer): void {
  const start = answer as TodayStart | null;
  // Not an answer we know: nothing goes in, and each screen asks for its own.
  if (!Array.isArray(start?.spaces)) return;
  const put = (key: readonly unknown[], data: unknown) => {
    // undefined: this answer has nothing to say about it, so its own read decides.
    if (data !== undefined) client.setQueryData(key, data, { updatedAt: at });
  };
  put(mySpacesKey(userId), start.spaces);
  put(profileKey(userId), start.profile ?? undefined);
  put(prayerLocationKey(userId), start.location);
  put(unreadKey(userId), start.unread);
  const space = start.space_id;
  if (!space || !start.day) return;
  put(onboardingKey(space, userId), start.onboarding);
  put(myDayKey(space, userId), start.day);
  put(mustRuleKey(space), start.must_rule ?? undefined);
  put(myBeltKey(space, userId), start.belt);
  put(overdueKey(space, userId), start.overdue);
  const own = start.day.tasks.filter((t) => !t.builtin).map((t) => t.id);
  if (own.length && start.targets) put(taskTargetsKey(own), new Map(Object.entries(start.targets)));
}

/** False while the first read is on its way for this member; true at once when there is none. */
export function useTodayStart(userId: string | null): boolean {
  const client = useQueryClient();
  const [waiting, setWaiting] = useState(() => startPending() !== null);
  useEffect(() => {
    if (!waiting || !userId) return undefined;
    let here = true;
    void (startPending() ?? Promise.resolve(null)).then((answer) => {
      if (!here) return;
      startUsed();
      // Someone else signed in meanwhile: theirs is asked for as usual.
      if (answer?.userId === userId) fillFromStart(client, answer);
      setWaiting(false);
    });
    return () => {
      here = false;
    };
  }, [client, userId, waiting]);
  return !waiting;
}
