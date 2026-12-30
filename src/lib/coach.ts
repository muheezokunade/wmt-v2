import { createContext, useCallback, useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { accessToken, freshAccessToken } from './auth';
import { saveGoal, type GoalDraft } from './goals';
import { readKept, writeKept } from './goalDrafts';
import { supabase } from './supabase';
import { pastLines } from './coachPast';
import { readSums, type Sums } from './coachSums';
import { goalSimulator3 } from './simulator/flag';
import { timeLimit } from './timeLimit';
import { appVersion } from './problems';
import type { CoachReply } from './coachPlan';
import type { ReportReason } from './coachReport';

/** COACH: "Plan with me". The database says whether it's open and holds the chat; the coach Worker talks to the model. */
export type CoachTurn = { id: string; said: string; reply: CoachReply };
export type CoachSession = { id: string; month: string; turns: CoachTurn[]; turns_left: number };
export type CoachState = {
  open: boolean;
  /** The version of the agreement they accepted and haven't stopped, or null. */
  agreed: string | null;
  /** New agreements are paused while the first members try it. */
  full: boolean;
  /** They said twice that they're under 18: closed for them until somebody checks. */
  shut?: boolean;
  /** COACH-REPORT: whether they can tell the owner that an answer isn't right. Not there when it isn't offered. */
  report?: boolean;
  /** COACH-PAST: whether they let us say how past goals went. Not there when it isn't offered. */
  past?: boolean;
  /** GOAL-SIM 3: whether they let us send what the simulator worked out. Not there when it isn't offered, or past goals is off. */
  sums?: boolean;
  session: CoachSession | null;
};
export type CoachAsk = { spaceId: string; sessionId: string | null; turnId: string; month: string; areas: string[]; goalIds: string[]; /** COACH-PAST: the lines they saw and left in. The Worker sends only those that are still true. */ past?: string[]; /** GOAL-SIM 3: the simulator's lines, the same way. */ sums?: string[]; text: string };
/** `said` is their message as we kept it: emails, numbers, links and anything about excused days are taken out first. */
export type CoachAnswer = { session_id: string | null; said: string; reply: CoachReply; /** Null when nothing was kept, so nothing changed. */ turns_left: number | null };

/** Every way a message can go unanswered: `past_changed`: a line about past goals isn't what they saw any more, so nothing was sent; `sums_changed`: the same for the simulator's. `today` is the member's limit, `slow` the minute's, `resting` the whole coach's budget.
 * Each one's screen has the quiet line with the contact, and coach.test.tsx goes through this list to check. */
export const FAILURES = ['network', 'server', 'not_signed_in', 'slow', 'today', 'resting', 'closed', 'not_agreed', 'ended', 'past_changed', 'sums_changed'] as const;
export type CoachFailure = (typeof FAILURES)[number];
export class CoachError extends Error {
  readonly reason: CoachFailure;
  constructor(reason: CoachFailure) {
    super(reason);
    this.reason = reason;
    this.name = 'CoachError';
  }
}

/** COACH-REPORT: `line` as they typed it, and `answer` exactly as the sheet showed it, or null when they didn't tick it. */
export type CoachReport = { spaceId: string; turnId: string; reason: ReportReason; line: string | null; answer: string | null };
/** `today`: ten already. `gone`: that chat isn't there any more. `changed`: the app is older than the Worker, so the two texts differ. */
export type ReportFailure = 'network' | 'server' | 'not_signed_in' | 'today' | 'gone' | 'changed';
export class ReportError extends Error {
  readonly reason: ReportFailure;
  constructor(reason: ReportFailure) {
    super(reason);
    this.reason = reason;
    this.name = 'ReportError';
  }
}

const coachUrl = import.meta.env.VITE_COACH_URL;
/** COACH-REPORT: only a build whose Privacy page says so offers it (deploy.yml: every build with the coach, unless COACH_REPORT_OFF). The database has its own switch. */
export const REPORT_BUILT = import.meta.env.VITE_COACH_REPORT === 'true';
/** COACH-PAST: only a build whose Privacy page says so offers it (deploy.yml: every build with the coach, unless COACH_PAST_OFF). The database has its own switch. */
export const PAST_BUILT = import.meta.env.VITE_COACH_PAST === 'true';
/** GOAL-SIM 3: only a build whose Privacy page says so offers it, and only with the simulator and past goals in it. The database and the Worker have their own switches. */
export const SUMS_BUILT = goalSimulator3 && PAST_BUILT && import.meta.env.VITE_COACH_SUMS === 'true';
/** A little longer than the Worker's own 20 seconds, so its answer wins over ours. */
const WAIT_MS = 25_000;
const ANSWERS: readonly CoachFailure[] = ['slow', 'today', 'resting', 'closed', 'not_agreed', 'ended', 'not_signed_in', 'past_changed', 'sums_changed'];

/** To the Worker with their sign-in, and once more with a fresh one. */
async function post(path: string, message: unknown): Promise<Response> {
  const token = await accessToken();
  if (!token) throw new CoachError('not_signed_in');
  const send = (bearer: string) => fetch(`${coachUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
    body: JSON.stringify(message),
    signal: timeLimit(WAIT_MS),
  });
  try {
    const response = await send(token);
    if (response.status === 401) {
      const fresh = await freshAccessToken();
      if (fresh && fresh !== token) return await send(fresh);
    }
    return response;
  } catch {
    throw new CoachError('network');
  }
}

async function ask(turn: CoachAsk): Promise<CoachAnswer> {
  if (!coachUrl) throw new CoachError('closed');
  const response = await post('/v1/turn', { space: turn.spaceId, session: turn.sessionId, turn: turn.turnId, month: turn.month, areas: turn.areas, goals: turn.goalIds,
    ...(turn.past?.length ? { past: turn.past } : {}), ...(turn.sums?.length ? { sums: turn.sums } : {}), text: turn.text });
  const body = (await response.json().catch(() => null)) as (CoachAnswer & { error?: string }) | null;
  if (response.ok && body?.reply) return body;
  throw new CoachError(ANSWERS.find((a) => a === body?.error) ?? 'server');
}

const REPORT_ANSWERS: readonly ReportFailure[] = ['not_signed_in', 'today', 'gone', 'changed'];
async function report({ spaceId, turnId, reason, line, answer }: CoachReport): Promise<'sent' | 'distress' | 'minor'> {
  const response = await post('/v1/report', { space: spaceId, turn: turnId, reason, line, answer, version: appVersion() })
    .catch((error: unknown) => { throw new ReportError(error instanceof CoachError && error.reason === 'not_signed_in' ? 'not_signed_in' : 'network'); });
  const body = (await response.json().catch(() => null)) as { result?: 'sent' | 'distress' | 'minor'; error?: string } | null;
  if (response.ok && body?.result) return body.result;
  throw new ReportError(REPORT_ANSWERS.find((a) => a === body?.error) ?? 'server');
}

async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await supabase().rpc(name, args);
  if (error) throw new CoachError(status === 0 ? 'network' : status === 401 ? 'not_signed_in' : 'server');
  return data as T;
}

const live = {
  state: () => call<CoachState>('my_coach'),
  agree: (version: string, adult: boolean) => call<void>('coach_agree', { p_version: version, p_adult: adult }),
  /** `young`: they said they're under 18. Answers whether it's now closed for them. */
  stop: (young = false) => call<boolean>('coach_stop', { p_young: young }),
  /** This chat is over: put away, or its plan saved as this goal. */
  finish: (session: string, saved: boolean) => call<void>('coach_finish', { p_session: session, p_saved: saved }),
  /** COACH-PAST: turn it on or off, and the lines as they are now. */
  setPast: (spaceId: string, on: boolean, version: string) => call<void>('coach_past_set', { p_space: spaceId, p_on: on, p_version: version }),
  past: async (spaceId: string) => pastLines(await call<unknown>('my_coach_past', { p_space: spaceId })),
  /** GOAL-SIM 3: the same for what the simulator worked out. */
  setSums: (spaceId: string, on: boolean, version: string) => call<void>('coach_sums_set', { p_space: spaceId, p_on: on, p_version: version }),
  sums: async (spaceId: string): Promise<Sums> => readSums(await call<unknown>('my_coach_sums', { p_space: spaceId })),
  ask,
  report,
  save: (spaceId: string, draft: GoalDraft) => saveGoal(spaceId, draft),
  /** Whether they've turned the coach's button off. Null: this database has no such setting yet. */
  buttonOff: async (userId: string): Promise<boolean | null> => {
    const { data, error } = await supabase().from('profiles').select('coach_button_hidden').eq('id', userId as string).single();
    if (error?.code === '42703') return null;
    if (error) throw error;
    return data.coach_button_hidden === true;
  },
  setButtonOff: async (userId: string, off: boolean): Promise<void> => {
    const { data, error } = await supabase().from('profiles').update({ coach_button_hidden: off }).eq('id', userId).select('id');
    if (error) throw error;
    if (!data.length) throw new Error('not_saved');
  },
};
export type CoachApi = typeof live;
/** The dev preview (/dev/coach) puts a pretend coach here. */
export const CoachApiContext = createContext<CoachApi>(live);

export const coachKey = (userId: string) => ['coach', userId] as const;
/** Asked only on Goals, New goal, Plan the month, Settings and in the coach itself. A failure reads as closed. */
export function useCoach(userId: string | null) {
  const api = useContext(CoachApiContext);
  // A build without the coach's address never offers it, whatever the database says. Settings can still stop and delete.
  const built = api !== live || Boolean(coachUrl);
  return useQuery({
    queryKey: coachKey(userId ?? ''), enabled: Boolean(userId), staleTime: 60_000, retry: false, queryFn: () => api.state(),
    select: (state) => ({ ...state, open: built && state.open, report: REPORT_BUILT || api !== live ? state.report : undefined, past: PAST_BUILT || api !== live ? state.past : undefined, sums: SUMS_BUILT || api !== live ? state.sums : undefined }),
  });
}

// COACH-BUTTON: whether to show the button, as this phone last heard today. Theirs alone, and gone when they sign out.
type Heard = { day: string; offer: boolean };
const heardKey = (userId: string) => `${userId}|coach-button`;
const dayOf = (at: number) => new Date(at).toDateString();
export const offers = (state: CoachState) => state.open && !(state.full && !state.agreed);

/**
 * Whether the button on every page is there for them. The database is asked at most once a day for this; the pages that
 * need the coach itself ask as before, and what they hear counts here too.
 */
export function useCoachOffered(userId: string | null): { offered: boolean; started: boolean } {
  const api = useContext(CoachApiContext);
  const built = api !== live || Boolean(coachUrl);
  const kept = userId ? readKept()[heardKey(userId)] as Heard | undefined : undefined;
  const heard = kept?.day === dayOf(Date.now()) ? kept : undefined;
  const { data, dataUpdatedAt } = useQuery({
    queryKey: coachKey(userId ?? ''), enabled: Boolean(userId) && built && !heard, staleTime: Infinity, retry: false, queryFn: () => api.state(),
  });
  const offer = data && offers(data);
  useEffect(() => {
    if (!userId || offer === undefined) return;
    const now: Heard = { day: dayOf(dataUpdatedAt), offer };
    const all = readKept();
    if (JSON.stringify(all[heardKey(userId)]) !== JSON.stringify(now)) writeKept({ ...all, [heardKey(userId)]: now });
  }, [userId, offer, dataUpdatedAt]);
  return { offered: built && (offer ?? heard?.offer ?? false), started: Boolean(data?.session?.turns.length) };
}

// COACH-BUTTON-OFF (Muheez, 28 Dec): they can turn the button off, in You > Settings. It's kept with their account, and the last
// answer on this phone, theirs alone, so the button never flashes at somebody who turned it off.
const offKey = (userId: string) => `${userId}|coach-button-off`;
const buttonKey = (userId: string) => ['coach-button-off', userId] as const;
function keepOffHere(userId: string, off: boolean): void {
  const all = readKept();
  if (all[offKey(userId)] !== off) writeKept({ ...all, [offKey(userId)]: off });
}

/** `asked`: only for people the coach is offered to. `known`: there is such a setting, and we may show its switch. */
export function useCoachButton(userId: string | null, asked: boolean): { off: boolean; known: boolean; setOff: (off: boolean) => Promise<void> } {
  const api = useContext(CoachApiContext);
  const client = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: buttonKey(userId ?? ''), enabled: Boolean(userId) && asked, staleTime: 60 * 60_000, retry: false, queryFn: () => api.buttonOff(userId as string),
  });
  useEffect(() => { if (userId && data !== undefined) keepOffHere(userId, data === true); }, [userId, data]);
  const setOff = useCallback(async (off: boolean) => {
    if (!userId) return;
    // An answer still on its way is from before this tap.
    await client.cancelQueries({ queryKey: buttonKey(userId) });
    const show = (value: boolean) => { client.setQueryData(buttonKey(userId), value); keepOffHere(userId, value); };
    show(off);
    try {
      await api.setButtonOff(userId, off);
    } catch (error) {
      show(!off);
      throw error;
    }
  }, [api, client, userId]);
  const kept = userId ? readKept()[offKey(userId)] : undefined;
  // Nothing heard yet, on this phone or from the account: wait for it. It couldn't be read: the button is there.
  const off = data !== undefined ? data === true : typeof kept === 'boolean' ? kept : !isError;
  return { off, known: data === undefined ? isError : data !== null, setOff };
}

// What they've typed and not sent, kept like a goal draft: on this phone, their own, gone when they sign out.
const typedKey = (userId: string) => `${userId}|coach`;
export const keptWords = (userId: string): string => {
  const kept = readKept()[typedKey(userId)];
  return typeof kept === 'string' ? kept : '';
};
export function keepWords(userId: string, text: string): void {
  const { [typedKey(userId)]: gone, ...rest } = readKept();
  if (text.trim()) writeKept({ ...rest, [typedKey(userId)]: text });
  else if (gone !== undefined) writeKept(rest);
}
