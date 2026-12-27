import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { CoachApiContext, coachKey, type CoachAnswer, type CoachApi, type CoachAsk, type CoachState } from '../../lib/coach';
import { planDraft, recounted, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION, REFER, REFER_FASTING } from '../../lib/coachWords';
import { GoalError, goalsKey, type GoalDraft } from '../../lib/goals';
import { profileKey } from '../../lib/you';
import { Component as Coach } from './Coach';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  const { useQuery } = await import('@tanstack/react-query');
  return { ...real, useGoals: (space: string, user: string | null, month: string, enabled = true) => useQuery({ queryKey: real.goalsKey(space, user ?? '', month), enabled, queryFn: async () => [] }) };
});

// COACH-RAMADAN: a plan for Ramadan, from the coach's first screen. Tue 2 Feb, 9 in the morning; Ramadan is expected Mon 8 Feb to Mon 8 Mar.
const USER = { id: 'u1', email: 'member@example.test' };
const SPACE = { id: 's1', slug: 'wmt', name: 'WMT', role: 'member' as const };
const FEB = '2027-02-01', MAR = '2027-03-01';
const DAYS = { starts: '2027-02-08', ends: '2027-03-08', begun: false };
const ASK: CoachReply = { kind: 'ask', say: 'When is your day quiet in Ramadan?', choices: ['Before suhoor'] };
const PLAN: CoachReply = { kind: 'plan', say: 'This keeps it light.', plan: { goal: 'A steady Ramadan', why: '', pillar: 'faith', actions: [
  { title: 'Read 2 pages', reason: 'You said it’s quiet then.', schedule: 'daily', days: null, anchor: 'at_time', at_time: '04:30' },
  { title: 'Call my mother', reason: 'You’re home by then.', schedule: 'days', days: [0, 3, 5], anchor: 'after_asr', at_time: null },
] } };
const open: CoachState = { open: true, agreed: COACH_VERSION, full: false, session: null, ramadan: DAYS };
const talking = (...replies: CoachReply[]): CoachState => ({ ...open, session: { id: 'c1', month: FEB, turns: replies.map((reply, i) => ({ id: `t${i}`, said: `Words ${i}`, reply })), turns_left: 8 - replies.length, ramadan: true } });

const ask = vi.fn<(turn: CoachAsk) => Promise<CoachAnswer>>(), save = vi.fn(), saveRamadan = vi.fn<(space: string, draft: GoalDraft) => Promise<string>>();
const finish = vi.fn<(session: string, saved: boolean) => Promise<void>>(), past = vi.fn<() => Promise<string[]>>();
let now: CoachState;
function Where() { const at = useLocation(); return <output>{at.pathname + at.search}</output>; }
function show(state: CoachState, url = '/goals/coach?ramadan') {
  now = state;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(coachKey(USER.id), state);
  client.setQueryData(profileKey(USER.id), { id: USER.id, time_zone: 'Africa/Lagos' });
  for (const month of [FEB, MAR]) client.setQueryData(goalsKey(SPACE.id, USER.id, month), []);
  const api = { state: async () => now, ask, save, saveRamadan, finish, past, add: vi.fn(), agree: vi.fn(), stop: vi.fn(async () => false), report: vi.fn(), setPast: vi.fn() } as unknown as CoachApi;
  render(
    <QueryClientProvider client={client}><AuthContext.Provider value={{ status: 'signed-in', user: USER }}><SpaceContext.Provider value={SPACE}><CoachApiContext.Provider value={api}>
      <MemoryRouter initialEntries={[url]}><Where /><Routes><Route path="/goals/coach" element={<Coach />} /><Route path="*" element={<p>elsewhere</p>} /></Routes></MemoryRouter>
    </CoachApiContext.Provider></SpaceContext.Provider></AuthContext.Provider></QueryClientProvider>);
}
const at = () => screen.getAllByRole('status').find((e) => e.tagName === 'OUTPUT')!.textContent;
const say = (words: string) => { fireEvent.change(screen.getByRole('textbox'), { target: { value: words } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 2, 9, 0));
  finish.mockResolvedValue(undefined); past.mockResolvedValue([]); saveRamadan.mockResolvedValue('g9');
  ask.mockResolvedValue({ session_id: 'c1', said: 'Mornings', reply: ASK, turns_left: 7 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('the way in is there only while there’s a Ramadan to plan', () => {
  for (const [ramadan, words] of [[DAYS, /Expected Monday 8 February\./], [{ ...DAYS, starts: '2027-02-15', begun: true }, /Starts tomorrow\./], [undefined, null]] as const) {
    show({ ...open, ramadan } as CoachState, '/goals/coach');
    const row = screen.queryByRole('link', { name: /Plan for Ramadan/ });
    expect(row?.getAttribute('href') ?? null).toBe(words ? '/goals/coach?ramadan' : null);
    if (words) expect(row!.textContent).toMatch(words);
    cleanup();
  }
});

it('off, or the address typed by hand: the ordinary first screen', () => {
  show({ ...open, ramadan: undefined } as unknown as CoachState);
  expect(screen.queryByText(/if the moon is seen/)).toBeNull();
  expect(screen.getByRole('group', { name: 'Areas' })).toBeTruthy();
});

it('its first screen says when, and what the coach can’t tell them', () => {
  show(open);
  expect(screen.getByText('Expected Monday 8 February, if the moon is seen')).toBeTruthy();
  expect(screen.getByText(/can’t tell you who should fast or how\. If you’re ill, ask your doctor and someone of knowledge/)).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Areas' })).toBeNull();
  expect(screen.queryByText('Goals I already have')).toBeNull();
});

it('only the first message says it’s for Ramadan. No date, area, goal or past goal goes with it', async () => {
  show({ ...open, past: true });
  say('I want to read a little');
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  const sent = ask.mock.calls[0]![0];
  expect(sent).toMatchObject({ ramadan: true, areas: [], text: 'I want to read a little' });
  expect(sent.goalIds).toEqual([]);
  expect(JSON.stringify(sent)).not.toMatch(/2027-02-08|2027-03-08/);
  expect(past).not.toHaveBeenCalled();
  await screen.findByText('When is your day quiet in Ramadan?');
  say('Mornings');
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(ask.mock.calls[1]![0]).not.toHaveProperty('ramadan');
});

it('the plan: its own days, Taraweeh as the app’s own bonus, and none of it a MUST', async () => {
  show(talking(ASK, PLAN));
  expect(screen.getByRole('heading', { name: 'Your day in Ramadan' })).toBeTruthy();
  expect(screen.getByText('Mon 8 Feb').nextSibling!.textContent).toBe('expected first day');
  expect(screen.getByText('Mon 8 Mar').nextSibling!.textContent).toBe('expected last day');
  expect(screen.getByText(/Taraweeh shows on Today each night of Ramadan, as a bonus/)).toBeTruthy();
  expect(screen.getByText(/It ends with Ramadan, so there’s nothing to do at the end of February/)).toBeTruthy();
  press('Save my Ramadan plan');
  await waitFor(() => expect(saveRamadan).toHaveBeenCalledTimes(1));
  expect(save).not.toHaveBeenCalled();
  const draft = saveRamadan.mock.calls[0]![1];
  // 8 to 28 February: 21 days of reading, and 9 Sundays, Wednesdays and Fridays.
  expect(draft).toMatchObject({ month: FEB, title: 'A steady Ramadan', target_value: 30 });
  expect(draft.actions.map((a) => a.must)).toEqual([false, false]);
  expect(await screen.findByText('Saved, in shaa Allaah')).toBeTruthy();
  expect(screen.getByText('Your Ramadan plan starts on Monday 8 February, if the moon is seen.')).toBeTruthy();
  expect(finish).toHaveBeenCalledWith('c1', true);
});

it('once Ramadan has begun it starts tomorrow, in tomorrow’s month, and says nothing about a month’s end', async () => {
  vi.setSystemTime(new Date(2027, 1, 28, 9, 0));
  show({ ...talking(ASK, PLAN), ramadan: { starts: '2027-03-01', ends: '2027-03-08', begun: true } });
  expect(screen.getByText('Mon 1 Mar').nextSibling!.textContent).toBe('the day it starts');
  expect(screen.getByText(/It ends with Ramadan\.$/)).toBeTruthy();
  press('Save my Ramadan plan');
  await waitFor(() => expect(saveRamadan).toHaveBeenCalledTimes(1));
  // 1 to 8 March: 8 days, and 3, 5 and 7 March.
  expect(saveRamadan.mock.calls[0]![1]).toMatchObject({ month: MAR, target_value: 11 });
  expect(await screen.findByText('Your Ramadan plan starts tomorrow.')).toBeTruthy();
});

it('the count follows the moon, and a target they typed stays theirs', () => {
  const draft = planDraft(PLAN.kind === 'plan' ? PLAN.plan : (undefined as never), FEB, new Date(), DAYS);
  expect(draft.target_value).toBe(30);
  expect(recounted(draft, new Date(), { ...DAYS, starts: '2027-02-09' }).target_value).toBe(29);
  expect(recounted({ ...draft, target_value: 5, ownTarget: true }, new Date(), { ...DAYS, starts: '2027-02-09' }).target_value).toBe(5);
});

it('a save the database refuses keeps the plan on the screen', async () => {
  saveRamadan.mockRejectedValue(new GoalError('invalid'));
  show(talking(ASK, PLAN));
  press('Save my Ramadan plan');
  expect(await screen.findByText(/We couldn’t save it as a Ramadan plan/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save my Ramadan plan' })).toBeTruthy();
  expect(finish).not.toHaveBeenCalled();
});

it('fasting with an illness is for their doctor and someone of knowledge; elsewhere the words are as before', () => {
  show(talking({ kind: 'refer', about: 'health' }));
  expect(screen.getByText(REFER_FASTING)).toBeTruthy();
  cleanup();
  const session = talking({ kind: 'refer', about: 'health' }).session!;
  delete session.ramadan;
  show({ ...open, session }, '/goals/coach');
  expect(screen.getByText(REFER.health)).toBeTruthy();
});

it('Ramadan has ended, or it’s switched off: that chat closes, and the ordinary coach is one tap away', () => {
  show({ ...talking(ASK, PLAN), ramadan: undefined } as unknown as CoachState);
  expect(screen.getByText('This plan has closed')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  press('Plan another goal');
  expect(finish).toHaveBeenCalledWith('c1', false);
  expect(at()).toBe('/goals/coach');
  expect(screen.getByRole('group', { name: 'Areas' })).toBeTruthy();
});

it('throwing it away starts a Ramadan chat again, not an ordinary one', async () => {
  show(talking(ASK, PLAN));
  press('Throw it away');
  const sheet = screen.queryByRole('dialog');
  if (sheet) fireEvent.click(within(sheet).getAllByRole('button').find((b) => /throw|yes/i.test(b.textContent ?? ''))!);
  await waitFor(() => expect(at()).toBe('/goals/coach?ramadan'));
  expect(screen.getByText('Expected Monday 8 February, if the moon is seen')).toBeTruthy();
});
