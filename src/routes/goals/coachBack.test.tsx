import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { CoachApiContext, CoachError, coachKey, type CoachAnswer, type CoachApi, type CoachAsk, type CoachState } from '../../lib/coach';
import { stepDay, type CoachReply } from '../../lib/coachPlan';
import { reportText } from '../../lib/coachReport';
import { COACH_VERSION, PRIVATE_BACK, QUIET, UNREAD_BACK } from '../../lib/coachWords';
import { goalsKey, type Action, type Goal } from '../../lib/goals';
import { profileKey } from '../../lib/you';
import { Component as Coach } from './Coach';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  const { useQuery } = await import('@tanstack/react-query');
  return { ...real, useGoals: (space: string, user: string | null, month: string, enabled = true) => useQuery({ queryKey: real.goalsKey(space, user ?? '', month), enabled, queryFn: async () => [] }) };
});

// COACH-BACK: "Back on track", from the coach's first screen. Wed 10 Feb, 9 in the morning.
const USER = { id: 'u1', email: 'member@example.test' };
const SPACE = { id: 's1', slug: 'wmt', name: 'WMT', role: 'member' as const };
const FEB = '2027-02-01';
const one = (id: string, title: string, actions: string[]): Goal => ({ id, month: FEB, pillar: 'learning', title, why: null, target_value: 60, target_unit: 'pages', position: 0, dropped_from: null,
  actions: actions.map((a, i) => ({ id: `${id}${i}`, title: a, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: true })) });
const READ = one('g1', 'Read every day', ['Read 2 pages', 'Phone away']);
const WALK = one('g2', 'Walk every day', ['Walk']);
const ASK: CoachReply = { kind: 'ask', say: 'When is tomorrow quiet?', choices: ['After Isha'] };
const STEP: CoachReply = { kind: 'step', say: 'One page is enough.', on: '2027-02-11', step: { title: 'Read 1 page', reason: 'You said mornings are quiet.', schedule: 'daily', days: null, anchor: 'morning', at_time: null } };
const REST: CoachReply = { kind: 'rest', say: 'I’m so sorry. Nothing needs planning today.' };
const open: CoachState = { open: true, agreed: COACH_VERSION, full: false, session: null, back: true };
const talking = (...replies: CoachReply[]): CoachState => ({ ...open, session: { id: 'c1', month: FEB, turns: replies.map((reply, i) => ({ id: `t${i}`, said: `Words ${i}`, reply })), turns_left: 5 - replies.length, back: true } });

const ask = vi.fn<(turn: CoachAsk) => Promise<CoachAnswer>>(), add = vi.fn<(goal: string, actions: Action[]) => Promise<void>>(), save = vi.fn();
const finish = vi.fn<(session: string, saved: boolean) => Promise<void>>(), past = vi.fn<() => Promise<string[]>>();
function Where() { const at = useLocation(); return <output>{at.pathname + at.search}</output>; }
function show(state: CoachState, url = '/goals/coach?back', goals: Goal[] = [READ, WALK]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(coachKey(USER.id), state);
  client.setQueryData(profileKey(USER.id), { id: USER.id, time_zone: 'Africa/Lagos' });
  client.setQueryData(goalsKey(SPACE.id, USER.id, FEB), goals);
  const api = { state: async () => state, ask, add, save, finish, past, agree: vi.fn(), stop: vi.fn(async () => false), report: vi.fn(), setPast: vi.fn() } as unknown as CoachApi;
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
  vi.setSystemTime(new Date(2027, 1, 10, 9, 0));
  finish.mockResolvedValue(undefined); add.mockResolvedValue(undefined); past.mockResolvedValue([]);
  ask.mockResolvedValue({ session_id: 'c1', said: 'Mornings', reply: ASK, turns_left: 4 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('the way in is there only when it’s on, in the same words for everybody', () => {
  for (const [back, there] of [[true, true], [undefined, false]] as const) {
    show({ ...open, back } as CoachState, '/goals/coach');
    expect(screen.queryByRole('link', { name: /It’s been a hard week/ })?.getAttribute('href') ?? null).toBe(there ? '/goals/coach?back' : null);
    cleanup();
  }
});

it('off, or the address typed by hand: the ordinary first screen', () => {
  show({ ...open, back: undefined } as unknown as CoachState);
  expect(screen.queryByText(/start again/)).toBeNull();
  expect(screen.getByRole('group', { name: 'Areas' })).toBeTruthy();
});

it('it asks about tomorrow, never why, and says what it can’t see', () => {
  show(open);
  expect(screen.getByRole('heading', { name: 'Back on track' })).toBeTruthy();
  expect(screen.getByPlaceholderText('What would help tomorrow?')).toBeTruthy();
  expect(screen.getByText(/can’t see how your week went, only what you type here/)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/why|got in the way|missed|failed|behind/i);
});

it('the first message says what kind of chat it is, and one goal by its id. Past goals are never asked for', async () => {
  show({ ...open, past: true });
  press(/Is it about one goal/);
  fireEvent.click(screen.getByRole('radio', { name: 'Walk every day' }));
  press('Done');
  expect(screen.getByText('About “Walk every day”')).toBeTruthy();
  say('Mornings');
  await screen.findByText('When is tomorrow quiet?');
  expect(ask.mock.calls[0]![0]).toMatchObject({ sessionId: null, back: true, areas: [], goalIds: ['g2'], past: [] });
  expect(ask.mock.calls[0]![0]).not.toHaveProperty('goalId');
  expect(JSON.stringify(ask.mock.calls)).not.toMatch(/Walk every day|Read/);
  expect(past).not.toHaveBeenCalled();
  press('After Isha');
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(ask.mock.calls[1]![0]).not.toHaveProperty('back');
});

it('only private things, or nothing readable: our words, about tomorrow', async () => {
  show(open);
  say('I’m on my period');
  expect(await screen.findAllByText((_, e) => e?.tagName === 'P' && e.textContent === PRIVATE_BACK)).toBeTruthy();
  say('👍');
  expect(await screen.findAllByText((_, e) => e?.tagName === 'P' && e.textContent === UNREAD_BACK)).toBeTruthy();
  expect(ask).not.toHaveBeenCalled();
});

it('one step: saved nowhere, and done is done', async () => {
  show(talking(ASK, STEP), '/goals/coach');
  expect(screen.getByRole('heading', { name: 'One small step' })).toBeTruthy();
  expect(screen.getByText('Tomorrow · Morning')).toBeTruthy();
  expect(screen.getByRole('link', { name: /Put up to three actions first/ }).getAttribute('href')).toBe('/you/grace/comeback');
  press('Okay, I’ll start there');
  await waitFor(() => expect(at()).toBe('/today'));
  expect(finish).toHaveBeenCalledWith('c1', false);
  expect(add).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('the day is right when they come back to it later', () => {
  const lagos = (iso: string) => stepDay('2027-02-11', 'Africa/Lagos', new Date(iso));
  expect(lagos('2027-02-10T22:59:00Z')).toBe('tomorrow');
  expect(lagos('2027-02-10T23:01:00Z')).toBe('today');
  expect(lagos('2027-02-11T23:01:00Z')).toBeNull();
  expect(stepDay('2027-02-11', 'America/New_York', new Date('2027-02-11T03:00:00Z'))).toBe('tomorrow');
  expect(stepDay('2027-03-01', 'Africa/Lagos', new Date('2027-02-28T12:00:00Z'))).toBe('tomorrow');
  vi.setSystemTime(new Date(2027, 1, 13, 9, 0));
  show(talking(STEP), '/goals/coach');
  expect(screen.getByText('Morning')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/tomorrow|today/i);
});

it('ask for another, and see the step again', () => {
  show(talking(STEP), '/goals/coach');
  press('Ask the coach to change it');
  expect(screen.getByRole('textbox')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('heading', { name: 'One small step' })).toBeTruthy();
});

it('the last answer is used: the step stays, and it can’t be changed again', () => {
  show(talking(ASK, ASK, ASK, STEP, { kind: 'refer', about: 'religion' }), '/goals/coach');
  expect(screen.getByText('That’s the end of this chat. Your step is still here.')).toBeTruthy();
  press('See your step');
  expect(screen.queryByRole('button', { name: 'Ask the coach to change it' })).toBeNull();
});

it('adding it to a goal: they choose which, see it first, and only then is it added', async () => {
  show(talking(STEP), '/goals/coach');
  press(/Add this step to a goal/);
  const sheet = within(screen.getByRole('dialog', { name: 'Which goal?' }));
  expect(sheet.getAllByRole('button', { name: /action/ }).map((b) => b.textContent)).toEqual(['Read every day2 actions now', 'Walk every day1 action now']);
  fireEvent.click(sheet.getByRole('button', { name: /Walk every day/ }));
  expect(screen.getByText('It starts on Thu 11 Feb. Your target stays the same.')).toBeTruthy();
  expect(add).not.toHaveBeenCalled();
  press('Don’t add it');
  expect(screen.getByRole('heading', { name: 'One small step' })).toBeTruthy();
  press(/Add this step to a goal/);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Walk every day/ }));
  press('Add to this goal');
  await screen.findByRole('heading', { name: 'Added, in shaa Allaah' });
  expect(add.mock.calls[0]).toMatchObject(['g2', [{ title: 'Read 1 page', schedule: 'daily', anchor: 'morning', must: false }]]);
  expect(add.mock.calls[0]![1]).toHaveLength(1);
});

it('no goal can take it: that way on isn’t there', () => {
  show(talking(STEP), '/goals/coach', []);
  expect(screen.queryByRole('button', { name: /Add this step/ })).toBeNull();
  cleanup();
  // The month's last day: nothing has a day left.
  vi.setSystemTime(new Date(2027, 1, 28, 9, 0));
  show(talking(STEP), '/goals/coach');
  expect(screen.queryByRole('button', { name: /Add this step/ })).toBeNull();
});

it('kind words, no step, and the contact', async () => {
  show(talking(REST), '/goals/coach');
  expect(screen.getByText('I’m so sorry. Nothing needs planning today.')).toBeTruthy();
  expect(screen.getByRole('link', { name: /Leave and pauses/ }).getAttribute('href')).toBe('/you/grace');
  for (const words of QUIET) expect(screen.getByText(words)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(document.body.textContent).not.toMatch(/step/i);
  press('Close the coach');
  await waitFor(() => expect(at()).toBe('/today'));
});

it('start again stays “Back on track”, and a failure keeps its name', async () => {
  show(talking(ASK, ASK, ASK, ASK, ASK), '/goals/coach');
  press('Start again');
  await waitFor(() => expect(at()).toBe('/goals/coach?back'));
  expect(await screen.findByRole('heading', { name: 'Back on track' })).toBeTruthy();
  ask.mockRejectedValueOnce(new CoachError('today'));
  say('Mornings');
  expect(await screen.findByRole('heading', { name: 'That’s all for today' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Back on track' })).toBeTruthy();
});

it('an ordinary chat never says it’s this one', async () => {
  show(open, '/goals/coach');
  say('I want to read');
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(ask.mock.calls[0]![0]).not.toHaveProperty('back');
});

it('what goes with “This answer isn’t right” is the step as they saw it', () => {
  expect(reportText(STEP)).toBe('One page is enough.\nOne step: Read 1 page (in the morning). You said mornings are quiet.');
  expect(reportText(REST)).toBe('I’m so sorry. Nothing needs planning today.');
});

it('tired of everything: the coach still answers, and our quiet line is there from then on. An ordinary hard week has none', () => {
  const with_ = (said: string, ...replies: CoachReply[]) => { const state = talking(...replies); state.session!.turns[0]!.said = said; return state; };
  show(with_('I’m tired of everything', ASK, ASK), '/goals/coach');
  expect(screen.getByRole('textbox')).toBeTruthy();
  for (const words of QUIET) expect(screen.getByText(words)).toBeTruthy();
  cleanup();
  show(with_('I’m tired of everything', ASK, STEP), '/goals/coach');
  expect(screen.getByRole('heading', { name: 'One small step' })).toBeTruthy();
  for (const words of QUIET) expect(screen.getByText(words)).toBeTruthy();
  cleanup();
  show(with_('I’m tired of this job', ASK, ASK), '/goals/coach');
  expect(screen.queryByText(QUIET[0])).toBeNull();
  cleanup();
  // Not on an ordinary chat: its screens are as they were.
  const ordinary = with_('I’m tired of everything', ASK, ASK);
  delete ordinary.session!.back;
  show(ordinary, '/goals/coach');
  expect(screen.queryByText(QUIET[0])).toBeNull();
});
