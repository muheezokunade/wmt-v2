import type { QueryClient } from '@tanstack/react-query';
import { taskTargetsKey } from '../../actionTarget';
import { myBeltKey } from '../../belts';
import { unreadKey } from '../../inbox';
import { addressSlug, lastSpaceId } from '../../lastSpace';
import { onboardingKey, type Onboarding } from '../../onboarding';
import { overdueKey, type OverdueItem } from '../../overdue';
import { prayerLocationKey } from '../../prayerLocation';
import { mySpacesKey, spaceForAddress, type MySpace } from '../../spaces';
import { mustRuleKey, myDayKey, type MyDay } from '../../today';
import { fillFromStart, type TodayStart } from '../../todayStart';
import { profileKey, type Profile } from '../../you';
import type { MemberStore, Send } from '../types';

/**
 * OFFLINE-2: the copy of Today that stays on the phone. It's what the first read brings (TODAY-FAST), taken from the
 * screen's own data, in two parts: what is the member's (her groups, profile) and what is one group's (its day).
 */
const MINE = 'mine';
const TODAY = 'today';
export type MineCopy = Pick<TodayStart, 'spaces' | 'profile' | 'location' | 'unread'>;
export type TodayCopy = Pick<TodayStart, 'onboarding' | 'must_rule' | 'belt' | 'overdue' | 'targets'> & {
  day: MyDay;
  /** When the day arrived, on this phone's clock. Today's own clock counts from it (day.now). */
  at: number;
  /** Names of her actions, today's and those of the last days, so a tick refused later can still be named. */
  titles: Record<string, string>;
};
const MOST_TITLES = 200;

/** The group on the screen: the same choice AppGate makes. */
export const spaceNow = (spaces: MySpace[]): MySpace | null => spaceForAddress(spaces, addressSlug(), lastSpaceId());

/** What Today doesn't need stays off the phone: an admin's words about a missed day, and what she said is hard for her. */
const lessOverdue = (items: OverdueItem[] | undefined) => items?.map((item) => ({ ...item, note: null }));
const lessOnboarding = (o: Onboarding | null | undefined) => (o ? { ...o, focus: [], blockers: [] } : o);

/**
 * Saves what is on the screen now. Returns the group's id, or null when there is nothing to save yet.
 * `askedAt` is when the day was asked for: a tick sent since then may be missing from it, and the store puts that back.
 */
export async function saveCopies(store: MemberStore, client: QueryClient, askedAt: number): Promise<string | null> {
  const userId = store.memberId;
  const spaces = client.getQueryData<MySpace[]>(mySpacesKey(userId));
  const space = spaces ? spaceNow(spaces) : null;
  if (!spaces || !space) return null;
  const read = client.getQueryState<MyDay>(myDayKey(space.id, userId));
  if (!read?.data) return null;
  const day = read.data;

  const before = await store.copy<MineCopy>(null, MINE);
  const today = await store.copy<TodayCopy>(space.id, TODAY);
  // A tick changes the day on the screen without the server sending it again: it still dates from when the server did.
  const same = today?.value.day.now === day.now;
  const own = day.tasks.filter((t) => !t.builtin).map((t) => t.id);
  const targets = own.length ? client.getQueryData<Map<string, string>>(taskTargetsKey(own)) : undefined;
  const names = [...day.tasks, ...(day.bonus ?? [])].map((t) => [t.id, t.title] as const);
  const old = Object.entries(today?.value.titles ?? {}).filter(([id]) => !names.some(([now]) => now === id));

  // The groups first: without them the rest can't be found again to be removed.
  const kept = await store.saveCopy<MineCopy>(null, MINE, {
    spaces,
    profile: client.getQueryData<Profile>(profileKey(userId)) ?? null,
    location: client.getQueryData<TodayStart['location']>(prayerLocationKey(userId)) ?? null,
    unread: client.getQueryData<number>(unreadKey(userId)) ?? 0,
  }, Date.now());
  if (!kept) return null;
  await store.saveCopy<TodayCopy>(space.id, TODAY, {
    day,
    at: same ? today!.value.at : read.dataUpdatedAt,
    titles: Object.fromEntries([...names, ...old].slice(0, MOST_TITLES)),
    onboarding: lessOnboarding(client.getQueryData<Onboarding | null>(onboardingKey(space.id, userId))),
    must_rule: client.getQueryData<boolean>(mustRuleKey(space.id)) ?? null,
    belt: client.getQueryData<TodayStart['belt']>(myBeltKey(space.id, userId)),
    overdue: lessOverdue(client.getQueryData<OverdueItem[]>(overdueKey(space.id, userId))),
    targets: targets ? Object.fromEntries(targets) : undefined,
  }, same ? today!.readAt : askedAt);
  // A group she has left takes its copy with it.
  for (const left of before?.value.spaces ?? []) if (!spaces.some((s) => s.id === left.id)) await store.removeCopy(left.id, TODAY);
  return space.id;
}

/** Removes her copies and nothing else: unsent work stays. The groups' first, since her own copy is what names them. */
export async function dropCopies(store: MemberStore): Promise<void> {
  const mine = await store.copy<MineCopy>(null, MINE);
  for (const space of mine?.value.spaces ?? []) await store.removeCopy(space.id, TODAY);
  await store.removeCopy(null, MINE);
}

/**
 * Puts the copies on the screen, dated when the server sent them. False when there's nothing to show: no copy, or none
 * for the group she used last (or this address's). Opening another group in its place would look like her actions had
 * changed. Never put over something the server has sent since.
 */
export async function showCopies(store: MemberStore, client: QueryClient, allowed: () => boolean): Promise<boolean> {
  const userId = store.memberId;
  const mine = (await store.copy<MineCopy>(null, MINE))?.value;
  const space = mine ? spaceNow(mine.spaces) : null;
  const today = space ? (await store.copy<TodayCopy>(space.id, TODAY))?.value : undefined;
  // Asked last: the server may have refused the sign-in while these were being read.
  if (!mine || !space || !today || !allowed()) return false;
  if (client.getQueryData(mySpacesKey(userId)) !== undefined || client.getQueryData(myDayKey(space.id, userId)) !== undefined) return true;
  const { at, titles: _titles, ...rest } = today;
  void _titles;
  fillFromStart(client, { userId, at, start: { ...mine, ...rest, space_id: space.id } satisfies TodayStart });
  return true;
}

/** The names of the actions these ticks are for, as far as the phone knows them. */
export async function titlesIn(store: MemberStore, sends: Send[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!sends.some((s) => s.kind === 'tick')) return found;
  for (const space of (await store.copy<MineCopy>(null, MINE))?.value.spaces ?? []) {
    for (const [id, title] of Object.entries((await store.copy<TodayCopy>(space.id, TODAY))?.value.titles ?? {})) found.set(id, title);
  }
  return found;
}
