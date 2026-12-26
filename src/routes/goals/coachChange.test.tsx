import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { CoachOffer } from '../../components/CoachOffer';
import { CoachApiContext, CoachError, coachKey, type CoachAnswer, type CoachApi, type CoachAsk, type CoachState } from '../../lib/coach';
import { newActionProblems, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION, QUIET } from '../../lib/coachWords';
import { goalsKey, GoalError, type Action, type Goal, type GoalDraft } from '../../lib/goals';
import { profileKey } from '../../lib/you';
import { Component as Coach } from './Coach';
import { ChangeCard } from './CoachChange';

// The goals as the database has them now: what a second read answers.
const db = vi.hoisted(() => ({ goals: [] as unknown[], down: false }));
vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  const { useQuery } = await import('@tanstack/react-query');
  return { ...real, useGoals: (space: string, user: string | null, month: string, enabled = true) => useQuery({ queryKey: real.goalsKey(space, user ?? '', month), enabled, queryFn: async () => { if (db.down) throw new Error('down'); return db.goals; } }) };
});

// COACH-CHANGE: a chat about a goal they already have. Mid-month, with the window shut: Wed 10 Feb.
const USER = { id: 'u1', email: 'member@example.test' };
const SPACE = { id: 's1', slug: 'wmt', name: 'WMT', role: 'member' as const };
const FEB = '2027-02-01';
const one = (id: string, title: string, actions: string[]): Goal => ({ id, month: FEB, pillar: 'learning', title, why: null, target_value: 60, target_unit: 'pages', position: 0, dropped_from: null,
  actions: actions.map((a, i) => ({ id: `${id}${i}`, title: a, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: true })) });
const READ = one('g1', 'Read every day', ['Read 2 pages', 'Phone away']);
const WALK = one('g2', 'Walk every day', ['Walk']);
const ASK: CoachReply = { kind: 'ask', say: 'When is your weekend quiet?', choices: [] };
const plan = (...titles: string[]): CoachReply => ({ kind: 'plan', say: 'Two small ones.', plan: { goal: 'New actions', why: '', pillar: 'learning', actions: titles.map((title) => ({ title, reason: 'You said so.', schedule: 'days', days: [6], anchor: 'morning', at_time: null })) } });
const open: CoachState = { open: true, agreed: COACH_VERSION, full: false, session: null, change: true };
const talking = (reply: CoachReply, goal: string | null = 'g1'): CoachState => ({ ...open, session: { id: 'c1', month: FEB, turns: [{ id: 't1', said: 'For the weekend', reply }], turns_left: 7, goal } });

const ask = vi.fn<(turn: CoachAsk) => Promise<CoachAnswer>>(), add = vi.fn<(goal: string, actions: Action[]) => Promise<void>>(), save = vi.fn<(space: string, draft: GoalDraft) => Promise<string>>();
const finish = vi.fn<(session: string, saved: boolean) => Promise<void>>(), past = vi.fn<() => Promise<string[]>>();
let client: QueryClient;
function Where() { const at = useLocation(); return <output>{at.pathname + at.search}</output>; }
function show(state: CoachState, url: string, goals: Goal[] = [READ, WALK], screenOf = <Coach />) {
  db.goals = goals;
  db.down = false;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(coachKey(USER.id), state);
  client.setQueryData(profileKey(USER.id), { id: USER.id, time_zone: 'Africa/Lagos' });
  client.setQueryData(goalsKey(SPACE.id, USER.id, FEB), goals);
  const api = { state: async () => state, ask, add, save, finish, past, agree: vi.fn(), stop: vi.fn(async () => false), report: vi.fn(), setPast: vi.fn() } as unknown as CoachApi;
  render(
    <QueryClientProvider client={client}><AuthContext.Provider value={{ status: 'signed-in', user: USER }}><SpaceContext.Provider value={SPACE}><CoachApiContext.Provider value={api}>
      <MemoryRouter initialEntries={[url]}><Where /><Routes><Route path="/goals/coach" element={screenOf} /><Route path="*" element={<p>elsewhere</p>} /></Routes></MemoryRouter>
    </CoachApiContext.Provider></SpaceContext.Provider></AuthContext.Provider></QueryClientProvider>);
}
const FROM_GOAL = `/goals/coach?goal=g1&month=${FEB}`;
const at = () => screen.getAllByRole('status').find((e) => e.tagName === 'OUTPUT')!.textContent;
const say = (words: string) => { fireEvent.change(screen.getByRole('textbox'), { target: { value: words } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 10, 9, 0));
  finish.mockResolvedValue(undefined); add.mockResolvedValue(undefined); past.mockResolvedValue([]);
  ask.mockResolvedValue({ session_id: 'c1', said: 'For the weekend', reply: ASK, turns_left: 7 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('the way in is there only when it’s on, and it leads to this goal', () => {
  for (const [state, there] of [[open, true], [{ ...open, change: undefined } as unknown as CoachState, false], [{ ...open, open: false }, false]] as const) {
    show(state, '/goals/coach', [READ], <CoachOffer goal="g1" month={FEB} atOnce />);
    expect(Boolean(screen.queryByRole('link'))).toBe(there);
    if (there) expect(screen.getByRole('link').getAttribute('href')).toBe(`/goals/coach?month=${FEB}&goal=g1`);
    cleanup();
  }
});

it('the first message names the goal by its id and sends nothing about its actions', async () => {
  show({ ...open, past: true }, FROM_GOAL);
  expect(screen.getByRole('heading', { name: 'What would help with “Read every day”?' })).toBeTruthy();
  expect(screen.getByText(/told this goal’s name, but not the actions/)).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Areas' })).toBeNull();
  say('For the weekend');
  await screen.findByText('When is your weekend quiet?');
  expect(ask.mock.calls[0]![0]).toMatchObject({ sessionId: null, goalId: 'g1', areas: [], goalIds: [], past: [] });
  expect(JSON.stringify(ask.mock.calls)).not.toMatch(/Read 2 pages|Phone away|Read every day/);
  expect(past).not.toHaveBeenCalled();
  say('Saturday');
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(ask.mock.calls[1]![0]).toMatchObject({ sessionId: 'c1' });
  expect(ask.mock.calls[1]![0]).not.toHaveProperty('goalId');
});

it('an ordinary chat never says it’s about a goal', async () => {
  show(open, '/goals/coach');
  say('I want to read');
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(ask.mock.calls[0]![0]).not.toHaveProperty('goalId');
});

it('nothing is added before they tap, and only new actions go: not one of theirs, and the goal isn’t saved', async () => {
  show(talking(plan('Read with tea', 'Choose a book')), '/goals/coach');
  expect(screen.getByRole('heading', { name: 'Read every day' })).toBeTruthy();
  expect(screen.getByText('They start on Thu 11 Feb. Your target stays the same.')).toBeTruthy();
  expect(add).not.toHaveBeenCalled();
  press('Add to this goal');
  await screen.findByRole('heading', { name: 'Added, in shaa Allaah' });
  expect(screen.getByText(/“Read every day” has 2 new actions. They start on Thu 11 Feb\./)).toBeTruthy();
  const [goal, sent] = add.mock.calls[0]!;
  expect(goal).toBe('g1');
  expect(sent.map((a) => [a.id, a.title, a.must])).toEqual([[undefined, 'Read with tea', false], [undefined, 'Choose a book', false]]);
  expect(save).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledWith('c1', true);
});

it('a name the goal already has is stopped here, by name', async () => {
  show(talking(plan('read 2 pages ', 'Choose a book')), '/goals/coach');
  press('Add to this goal');
  expect((await screen.findByRole('alert')).textContent).toContain('“read 2 pages” is already on this goal');
  expect(add).not.toHaveBeenCalled();
});

it('the answer was lost, and they try again: once they’re all there it’s done, never added twice', async () => {
  show(talking(plan('Read with tea')), '/goals/coach');
  add.mockRejectedValueOnce(new GoalError('network'));
  press('Add to this goal');
  await screen.findByText(/nothing is added yet/);
  add.mockRejectedValueOnce(new GoalError('already_there'));
  db.goals = [{ ...READ, actions: [...READ.actions, { ...READ.actions[0]!, id: 'new', title: 'Read with tea' }] }];
  press('Add to this goal');
  await screen.findByRole('heading', { name: 'Added, in shaa Allaah' });
});

it('one of them was added elsewhere: it says so, and nothing is called done', async () => {
  show(talking(plan('Read with tea', 'Choose a book')), '/goals/coach');
  add.mockRejectedValueOnce(new GoalError('already_there'));
  db.goals = [{ ...READ, actions: [...READ.actions, { ...READ.actions[0]!, id: 'new', title: 'Read with tea' }] }];
  press('Add to this goal');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('already on this goal'));
  expect(finish).not.toHaveBeenCalled();
});

it('refused as already there, and we can’t look: we don’t guess', async () => {
  show(talking(plan('Read with tea')), '/goals/coach');
  db.down = true;
  add.mockRejectedValueOnce(new GoalError('already_there'));
  press('Add to this goal');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('We couldn’t add them just now'));
  expect(finish).not.toHaveBeenCalled();
});

it('the month’s last day: nothing can be added', () => {
  vi.setSystemTime(new Date(2027, 1, 28, 9, 0));
  show(talking(plan('Read with tea')), '/goals/coach');
  expect(screen.getByRole('button', { name: 'Add to this goal' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('no days left');
});

it.each([['another goal', 'g2', 'It’s about “Walk every day”.'], ['a new goal', null, 'It’s about a new goal.']])('a chat about %s is open: they choose, and nothing closes by itself', async (_what, about, line) => {
  show(talking(ASK, about), FROM_GOAL);
  expect(screen.getByText(line)).toBeTruthy();
  expect(finish).not.toHaveBeenCalled();
  press('Close it and start this one');
  await screen.findByRole('heading', { name: 'What would help with “Read every day”?' });
  expect(finish).toHaveBeenCalledWith('c1', false);
});

it('or they carry on with the open one', async () => {
  show(talking(ASK, null), FROM_GOAL);
  press('Carry on with that one');
  await screen.findByText('When is your weekend quiet?');
  expect(at()).toBe('/goals/coach');
  expect(finish).not.toHaveBeenCalled();
});

it('the goal is gone, before or after they write: it says so, with the contact', async () => {
  show(open, `/goals/coach?goal=x&month=${FEB}`);
  expect(screen.getByRole('heading', { name: 'We can’t find that goal any more' })).toBeTruthy();
  cleanup();
  show(open, FROM_GOAL);
  ask.mockRejectedValueOnce(new CoachError('goal_gone'));
  say('For the weekend');
  await screen.findByRole('heading', { name: 'We can’t find that goal any more' });
  expect(screen.getByText(QUIET[0])).toBeTruthy();
});

it('no answer: they can add an action themselves, on the goal’s own page', async () => {
  show(open, FROM_GOAL);
  ask.mockRejectedValueOnce(new CoachError('network'));
  say('For the weekend');
  expect((await screen.findByRole('link', { name: 'Add an action myself' })).getAttribute('href')).toBe(`/goals/g1/edit?month=${FEB}`);
});

it('thrown away, the next chat is about the same goal', async () => {
  show(talking(plan('Read with tea')), '/goals/coach');
  press('Throw it away');
  await screen.findByRole('heading', { name: 'What would help with “Read every day”?' });
  expect(at()).toBe(`/goals/coach?goal=g1&month=${FEB}`);
});

it('switched off: the link opens the ordinary coach', () => {
  show({ ...open, change: undefined } as unknown as CoachState, FROM_GOAL);
  expect(screen.getByRole('group', { name: 'Areas' })).toBeTruthy();
});

it('what stops new actions', () => {
  const a = (title: string): Action => ({ title, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false });
  expect(newActionProblems([], [])).toEqual(['Add at least one action.']);
  expect(newActionProblems([a('Walk')], ['Read'])).toEqual([]);
  expect(newActionProblems([a('Walk'), a('walk')], [])).toEqual(['“walk” is already on this goal. Change its name, or remove it here.']);
  expect(newActionProblems([a('')], [''])).toEqual(['Every action needs a name.']);
});

it('the card for a change: now, after, and how it stands', () => {
  const before = { title: 'Read 10 pages', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null } as const;
  const take = vi.fn();
  const card = (step: 'now' | 'ask' | 'waiting') => render(<ChangeCard now={before} after={{ ...before, title: 'Read 5 pages' }} reason="You said 10 is too much." step={step} starts="Mon 1 Mar" onTake={take} onLeave={vi.fn()} />);
  card('ask');
  expect(screen.getByText('Needs an admin’s yes')).toBeTruthy();
  expect(screen.getByText(/stays as it is now/)).toBeTruthy();
  press('Write my request');
  expect(take).toHaveBeenCalledOnce();
  cleanup();
  card('now');
  expect(screen.getByText(/It changes from Mon 1 Mar/)).toBeTruthy();
  cleanup();
  card('waiting');
  expect(screen.queryByRole('button', { name: /Write my request|Change it/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'See your request' })).toBeTruthy();
});
