import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { CoachApiContext, CoachError, coachKey, FAILURES, ReportError, type CoachAnswer, type CoachAsk, type CoachFailure, type CoachReport, type CoachState, type ReportFailure } from '../../lib/coach';
import { PAST_VERSION } from '../../lib/coachPast';
import { coachMonth, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION, DISTRESS_CONTACT, privateWords, QUIET, REFER, STUCK, unreadWords } from '../../lib/coachWords';
import { goalsKey, monthName, monthStart, nextMonthStart, type Action, type GoalDraft } from '../../lib/goals';
import { profileKey } from '../../lib/you';
import { LAST_STEP_WHATSAPP } from '../../lib/whatsappLastStep';
import { CoachOffer } from '../../components/CoachOffer';
import { CoachStop } from '../you/CoachStop';
import { Component as Coach } from './Coach';

// COACH: what a member sees and does, with the database and the coach Worker standing in.
const USER = { id: 'u1', email: 'member@example.test' };
const SPACE = { id: 's1', slug: 'wmt', name: 'WMT', role: 'member' as const };
const ASK: CoachReply = { kind: 'ask', say: 'When are you free?', choices: ['On the bus'] };
const PLAN: CoachReply = { kind: 'plan', say: 'A small start.', plan: { goal: 'Read more', why: 'I want my evenings back', pillar: 'learning', actions: [
  { title: 'Read 2 pages', reason: 'You said the bus is quiet.', schedule: 'daily', days: null, anchor: 'morning', at_time: null },
  { title: 'Phone away', reason: 'You said it eats the evening.', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null },
] } };
const open: CoachState = { open: true, agreed: COACH_VERSION, full: false, session: null };
const talking = (reply: CoachReply, turns_left = 7): CoachState => ({ ...open, session: { id: 'c1', month: nextMonthStart(new Date()), turns: [{ id: 't1', said: 'I want to read', reply }], turns_left } });

const api = {
  state: vi.fn<() => Promise<CoachState>>(), agree: vi.fn<(version: string, adult: boolean) => Promise<undefined>>(), stop: vi.fn<(young?: boolean) => Promise<boolean>>(async () => false),
  finish: vi.fn<(session: string, saved: boolean) => Promise<undefined>>(), ask: vi.fn<(turn: CoachAsk) => Promise<CoachAnswer>>(),
  report: vi.fn<(r: CoachReport) => Promise<'sent' | 'distress' | 'minor'>>(async () => 'sent'),
  save: vi.fn<(space: string, draft: GoalDraft) => Promise<string>>(async () => 'g1'), saveRamadan: vi.fn<(space: string, draft: GoalDraft) => Promise<string>>(async () => 'g1'),
  add: vi.fn<(goal: string, actions: Action[]) => Promise<undefined>>(async () => undefined),
  setPast: vi.fn<(space: string, on: boolean, version: string) => Promise<undefined>>(async () => undefined), past: vi.fn<(space: string) => Promise<string[]>>(async () => []),
};
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); api.agree.mockResolvedValue(undefined); api.finish.mockResolvedValue(undefined); api.past.mockResolvedValue([]); api.ask.mockResolvedValue({ session_id: 'c1', said: 'I want to read', reply: ASK, turns_left: 7 }); });
afterEach(cleanup);
function show(state: CoachState, screenOf = <Coach />) {
  api.state.mockResolvedValue(state);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(coachKey(USER.id), state);
  client.setQueryData(profileKey(USER.id), { id: USER.id, time_zone: 'Africa/Lagos' });
  client.setQueryData(goalsKey(SPACE.id, USER.id, monthStart(new Date())), []);
  client.setQueryData(goalsKey(SPACE.id, USER.id, nextMonthStart(new Date())), []);
  render(
    <QueryClientProvider client={client}><AuthContext.Provider value={{ status: 'signed-in', user: USER }}><SpaceContext.Provider value={SPACE}><CoachApiContext.Provider value={api}>
      <MemoryRouter initialEntries={['/goals/coach']}><Routes><Route path="/goals/coach" element={screenOf} /><Route path="*" element={<p>elsewhere</p>} /></Routes></MemoryRouter>
    </CoachApiContext.Provider></SpaceContext.Provider></AuthContext.Provider></QueryClientProvider>);
  return client;
}
const say = (words: string) => { fireEvent.change(screen.getByRole('textbox'), { target: { value: words } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })); };

it('the card is there only when the coach is open and has room', () => {
  for (const [state, there] of [[open, true], [{ ...open, open: false }, false], [{ ...open, agreed: null, full: true }, false]] as const) {
    show(state, <CoachOffer />);
    expect(Boolean(screen.queryByText('Plan with me'))).toBe(there);
    cleanup();
  }
});

it('nothing is sent before they say they are 18 and agree', async () => {
  show({ ...open, agreed: null });
  const start = screen.getByRole('button', { name: 'Agree and start' }) as HTMLButtonElement;
  const [adult, yes] = screen.getAllByRole('checkbox');
  expect([adult, yes].map((tick) => (tick as HTMLInputElement).checked)).toEqual([false, false]);
  expect(screen.getByText('It’s an AI, not a person')).toBeTruthy();
  // The whole of it is one tap away, before they agree.
  fireEvent.click(screen.getByRole('button', { name: 'Read all of it' }));
  expect(within(screen.getByRole('dialog')).getByText('What WMT never adds')).toBeTruthy();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  fireEvent.click(yes!);
  expect(start.disabled).toBe(true);
  fireEvent.click(adult!);
  fireEvent.click(start);
  await waitFor(() => expect(api.agree).toHaveBeenCalledWith(COACH_VERSION, true));
  expect(api.ask).not.toHaveBeenCalled();
  expect(await screen.findByRole('textbox')).toBeTruthy();
  expect(screen.getByText('An AI, not a person. It can be wrong.')).toBeTruthy();
});

it('sends what they typed, and shows the answer and the quick replies', async () => {
  show(open);
  say('I want to read');
  await screen.findByText('When are you free?');
  expect(api.ask.mock.calls[0]![0]).toMatchObject({ spaceId: 's1', sessionId: null, text: 'I want to read', areas: [], goalIds: [] });
  fireEvent.click(screen.getByRole('button', { name: 'On the bus' }));
  await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(2));
  expect(api.ask.mock.calls[1]![0]).toMatchObject({ sessionId: 'c1', text: 'On the bus' });
});

it('no answer: the words stay, and trying again is the same message', async () => {
  show(open);
  api.ask.mockRejectedValueOnce(new CoachError('network'));
  say('I want to read');
  await screen.findByText(/couldn’t reach the coach/);
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('I want to read');
  expect(screen.getByRole('link', { name: 'Write the goal myself' }).getAttribute('href')).toContain('/goals/new');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('When are you free?');
  expect(api.ask.mock.calls[1]![0].turnId).toBe(api.ask.mock.calls[0]![0].turnId);
});

it.each<[CoachFailure, string]>([['today', 'That’s all for today'], ['resting', 'The coach is resting'], ['closed', 'The coach is closed for now']])('%s: it says so, and the goal editor is there', async (reason, title) => {
  show(open);
  api.ask.mockRejectedValueOnce(new CoachError(reason));
  say('I want to read');
  await screen.findByText(title);
  expect(screen.getAllByRole('link').some((a) => a.getAttribute('href')?.startsWith('/goals/new'))).toBe(true);
});

it('distress is answered on the phone, with nothing sent', async () => {
  show(talking(ASK));
  say('honestly I want to die');
  await screen.findByRole('heading', { name: 'Let’s leave the plan for now' });
  expect(api.ask).not.toHaveBeenCalled();
  // Danger now comes before the person, and nothing they typed, or anything we wrote, goes with either link.
  const links = screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
  expect(links).toEqual([['112', 'tel:112'], ['Message Muheez on WhatsApp', `https://wa.me/${LAST_STEP_WHATSAPP}`], ['Call Muheez', `tel:+${LAST_STEP_WHATSAPP}`]]);
  expect(document.body.textContent).toContain('If you or someone else is in danger now, call 112 or your local emergency number, or go to someone near you.');
  expect(document.body.textContent).not.toContain('want to die');
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('distress the coach heard shows the same screen', async () => {
  show(open);
  api.ask.mockResolvedValueOnce({ session_id: null, said: '', reply: { kind: 'distress' }, turns_left: 0 });
  say('everything is heavy');
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
});

it.each([['their own words', true], ['the model heard it', false]])('under 18, from %s: it ends, and the agreement and chats go', async (_how, typed) => {
  show(talking(ASK));
  if (!typed) api.ask.mockResolvedValueOnce({ session_id: null, said: '', reply: { kind: 'minor' }, turns_left: 0 });
  say(typed ? 'I’m 15 and I want to read' : 'after school');
  await screen.findByRole('heading', { name: 'The coach is for adults' });
  expect(api.ask).toHaveBeenCalledTimes(typed ? 0 : 1);
  expect(api.stop.mock.calls).toEqual([[true]]);
  expect(screen.getByText(/We’ve deleted your chats/)).toBeTruthy();
  expect(screen.getByText(/you can open the coach and agree again/)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('under 18, said twice: it stays closed for them, now and on the next visit', async () => {
  api.stop.mockResolvedValueOnce(true);
  show(talking(ASK));
  say('I’m 15 and I want to read');
  expect(await screen.findByText(/You’ve told us this twice, so the coach stays closed for you/)).toBeTruthy();
  cleanup();
  show({ open: false, shut: true, agreed: null, full: false, session: null });
  expect(screen.getByText(/You’ve told us this twice/)).toBeTruthy();
});

it('nothing to read in it: its own line, and nothing is sent', () => {
  show(open);
  say('👍');
  expect(screen.getByText(unreadWords(monthName(coachMonth('Africa/Lagos'))))).toBeTruthy();
  expect(screen.queryByText(/That’s private/)).toBeNull();
  expect(api.ask).not.toHaveBeenCalled();
});

it('no answer passed our check: a line that moves them on, their words to change, and the ordinary editor', async () => {
  show(open);
  api.ask.mockResolvedValueOnce({ session_id: 'c1', said: 'Plan everything', reply: { kind: 'stuck' }, turns_left: 7 });
  say('Plan everything');
  await waitFor(() => expect(screen.getAllByText(STUCK).length).toBeGreaterThan(0));
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Plan everything');
  expect(screen.getByRole('link', { name: 'Write the goal myself' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('Anthropic wouldn’t answer: our words, and who to contact if they aren’t safe', () => {
  show(talking({ kind: 'refer', about: 'refused' }));
  expect(screen.getAllByText(REFER.other).length).toBeGreaterThan(0);
  expect(screen.getByText(/If you’re not safe, or you’re thinking of hurting yourself, please contact:/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Message Muheez on WhatsApp' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Call Muheez' })).toBeTruthy();
});

it('not one of the people it’s open to: the address by hand goes back to Goals, and says nothing about a coach', () => {
  show({ open: false, shut: false, agreed: null, full: false, session: null });
  expect(document.body.textContent).toBe('elsewhere');
});

it('excused days: not sent, not shown back, and only the rest goes', async () => {
  show(open);
  say('I’m on my period');
  expect(screen.getByText(privateWords(monthName(coachMonth('Africa/Lagos'))))).toBeTruthy();
  expect(api.ask).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain('period');
  say('I’m on my period, but I want to read');
  await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(1));
  expect(api.ask.mock.calls[0]![0].text).toBe('I want to read');
});

it('something for a person: our words, not the model’s', () => {
  show(talking({ kind: 'refer', about: 'religion' }));
  expect(screen.getAllByText(REFER.religion).length).toBeGreaterThan(0);
});

it('a plan: saved only on their tap, through the goal editor’s save, with no MUST and the app’s own target', async () => {
  show(talking(PLAN, 5));
  expect(api.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
  const [space, draft] = api.save.mock.calls[0]!;
  expect(space).toBe('s1');
  expect(draft.actions.map((a) => a.must)).toEqual([false, false]);
  const month = nextMonthStart(new Date());
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  expect(draft).toMatchObject({ month, title: 'Read more', why: 'I want my evenings back', target_value: days * 2 });
  await waitFor(() => expect(api.finish).toHaveBeenCalledWith('c1', true));
});

/** Their goals for the plan's month, as the database gives them. */
const asKept = (draft: GoalDraft, id: string) => ({ ...draft, id, position: 0, dropped_from: null, actions: draft.actions.map((a, i) => ({ ...a, id: `${id}-${i}` })) });
const soon = () => new Promise((done) => { setTimeout(done, 20); });

it('while it saves, their new goal is never taken for one they already had', async () => {
  let ended = (): void => undefined;
  api.finish.mockReturnValue(new Promise((done) => { ended = () => done(undefined); }));
  const month = nextMonthStart(new Date());
  const client = show(talking(PLAN, 5));
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(api.finish).toHaveBeenCalled());
  // On a slow phone their goals come back, with the new one in them, before the next screen.
  const saved = api.save.mock.calls[0]![1];
  await act(async () => { client.setQueryData(goalsKey(SPACE.id, USER.id, month), [asKept(saved, 'g1')]); await soon(); });
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeTruthy();
  expect(document.body.textContent).not.toContain('You already have');
  act(() => ended());
  expect(await screen.findByRole('heading', { name: /^Saved to / })).toBeTruthy();
});

it('an action they really had before is still offered as "keep both": the same one line until it’s saved, then gone', async () => {
  let ended = (): void => undefined;
  api.finish.mockReturnValue(new Promise((done) => { ended = () => done(undefined); }));
  const month = nextMonthStart(new Date());
  const client = show(talking(PLAN, 5));
  const older = { month, title: 'My mornings', pillar: 'learning', why: null, target_value: 30, target_unit: 'days',
    actions: [{ title: 'Read 2 pages', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false }] } as GoalDraft;
  await act(async () => { client.setQueryData(goalsKey(SPACE.id, USER.id, month), [asKept(older, 'g0')]); await soon(); });
  const lines = () => [...document.querySelectorAll('p')].map((p) => p.textContent).filter((words) => words?.startsWith('You already have'));
  const one = ['You already have “Read 2 pages”. Remove it here, or keep both.'];
  expect(lines()).toEqual(one);
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(api.finish).toHaveBeenCalled());
  await act(async () => { client.setQueryData(goalsKey(SPACE.id, USER.id, month), [asKept(older, 'g0'), asKept(api.save.mock.calls[0]![1], 'g1')]); await soon(); });
  expect(lines()).toEqual(one);
  act(() => ended());
  expect(await screen.findByRole('heading', { name: /^Saved to / })).toBeTruthy();
  expect(lines()).toEqual([]);
});

it('the plan: the goal, why, target and each action open when tapped, in the order of the day', async () => {
  show(talking({ ...PLAN, plan: { ...PLAN.plan, actions: [...PLAN.plan.actions].reverse() } } as CoachReply, 5));
  const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent);
  expect(steps()[0]).toContain('Morning · every day');
  expect(steps()[1]).toContain('After Isha · every day');
  fireEvent.click(screen.getByRole('button', { name: 'Change your goal and why it matters' }));
  fireEvent.change(screen.getByLabelText('Your goal'), { target: { value: 'Read at dawn' } });
  fireEvent.change(screen.getByLabelText('Why it matters'), { target: { value: 'For calm' } });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('heading', { name: 'Read at dawn' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Change the target/ }));
  fireEvent.change(screen.getByLabelText(/^Target for/), { target: { value: '40' } });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: /Read 2 pages/ }));
  fireEvent.change(screen.getByDisplayValue('Read 2 pages'), { target: { value: 'Read 3 pages' } });
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
  expect(api.save.mock.calls[0]![1]).toMatchObject({ title: 'Read at dawn', why: 'For calm', target_value: 40, actions: [{ title: 'Read 3 pages' }, { title: 'Phone away' }] });
});

it('Throw it away is still there, and what the coach says about a change is shown', async () => {
  const state = talking(PLAN, 5);
  state.session!.turns.push({ id: 't2', said: 'make it later', reply: { ...PLAN, say: 'I moved it to the evening.' } as CoachReply });
  show(state);
  expect(screen.getByText('I moved it to the evening.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Throw it away' }));
  expect(await screen.findByRole('textbox')).toBeTruthy();
  expect(api.save).not.toHaveBeenCalled();
});

it('areas and the goals they choose to include are sent, and the box keeps its name', async () => {
  show(open);
  fireEvent.click(screen.getByRole('button', { name: 'Study' }));
  expect(screen.getByRole('button', { name: 'Study' }).getAttribute('aria-pressed')).toBe('true');
  say('I want to read');
  expect(screen.getByLabelText(/What do you want, and what are your days like|Your answer/)).toBeTruthy();
  await waitFor(() => expect(api.ask.mock.calls[0]![0]).toMatchObject({ areas: ['study'] }));
});

it('distress has no picture behind it', async () => {
  show(talking({ kind: 'distress' }));
  expect(document.querySelector('[class*="sky"]')).toBeNull();
  expect(screen.getByRole('alert')).toBeTruthy();
});

it('the last answer is used: start again keeps their first message, ready to send', async () => {
  show(talking(ASK, 0));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'See your plan' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
  expect(((await screen.findByRole('textbox')) as HTMLTextAreaElement).value).toBe('I want to read');
  expect(api.finish).toHaveBeenCalledWith('c1', false);
  expect(api.ask).not.toHaveBeenCalled();
});

it.each([0, 3])('a plan is never lost when they ask something else after it (%s answers left)', (left) => {
  const state = talking(PLAN, left);
  state.session!.turns.push({ id: 't2', said: 'is music haram?', reply: { kind: 'refer', about: 'religion' } });
  show(state);
  fireEvent.click(screen.getByRole('button', { name: 'See your plan' }));
  expect(screen.getByRole('heading', { name: 'Read more' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^Save/ })).toBeTruthy();
});

it('About, then one tap: stopped, and what they were typing goes too', async () => {
  show(talking(ASK));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'half a thought' } });
  expect(JSON.stringify({ ...localStorage })).toContain('half a thought');
  fireEvent.click(screen.getByRole('button', { name: 'About' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop and delete my chats' }));
  await waitFor(() => expect(api.stop).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(JSON.stringify({ ...localStorage })).not.toContain('half a thought');
});

it('Settings: stop is there for anyone who agreed, even while the coach is closed, and for nobody else', async () => {
  show({ ...open, agreed: null }, <CoachStop userId={USER.id} />);
  expect(screen.queryByRole('button')).toBeNull();
  cleanup();
  show({ ...open, open: false }, <CoachStop userId={USER.id} />);
  api.stop.mockRejectedValueOnce(new CoachError('network'));
  fireEvent.click(screen.getByRole('button', { name: 'Stop and delete my chats' }));
  expect((await screen.findByRole('alert')).textContent).toContain('nothing was deleted');
  fireEvent.click(screen.getByRole('button', { name: 'Stop and delete my chats' }));
  await screen.findByText(/Your chats are deleted/);
  expect(screen.queryByRole('button')).toBeNull();
});

// COACH-PAST: how past goals went. Off by default, and never more than the lines they saw and left in.
const READ = '"Read every day" went well in November.';
const WALK = '"Walk after work" was hard in November.';

it('past goals: nothing about it when it isn’t offered', () => {
  show(open);
  expect(screen.queryByText('Use how my past goals went')).toBeNull();
  expect(api.past).not.toHaveBeenCalled();
});

it('past goals: off until they agree on its own sheet, and nothing is asked for before that', async () => {
  show({ ...open, past: false });
  api.past.mockResolvedValue([READ]);
  fireEvent.click(screen.getByRole('button', { name: /Use how my past goals went/ }));
  const sheet = within(screen.getByRole('dialog'));
  const on = sheet.getByRole('button', { name: 'Turn it on' }) as HTMLButtonElement;
  expect((sheet.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  expect(on.disabled).toBe(true);
  expect(api.past).not.toHaveBeenCalled();
  fireEvent.click(sheet.getByRole('checkbox'));
  fireEvent.click(on);
  await screen.findByText(READ);
  expect(api.setPast).toHaveBeenCalledWith('s1', true, PAST_VERSION);
});

it('past goals: what was left out isn’t sent, and the same lines go with the rest of the chat', async () => {
  api.past.mockResolvedValue([READ, WALK]);
  show({ ...open, past: true });
  fireEvent.click(await screen.findByRole('button', { name: `Leave out: ${WALK}` }));
  expect(screen.getByRole('button', { name: `Put back: ${WALK}` })).toBeTruthy();
  say('I want to read');
  await screen.findByText('When are you free?');
  expect(api.ask.mock.calls[0]![0].past).toEqual([READ]);
  fireEvent.click(screen.getByRole('button', { name: 'On the bus' }));
  await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(2));
  expect(api.ask.mock.calls[1]![0].past).toEqual([READ]);
});

it('past goals: a line that changed sends nothing and shows the new one', async () => {
  api.past.mockResolvedValueOnce([READ]).mockResolvedValue([WALK]);
  show({ ...open, past: true });
  await screen.findByText(READ);
  api.ask.mockRejectedValueOnce(new CoachError('past_changed'));
  say('I want to read');
  await screen.findByText(WALK);
  expect(screen.getByRole('alert').textContent).toContain('nothing was sent');
  expect(screen.queryByText(READ)).toBeNull();
});

it.each([['no lines yet', () => Promise.resolve([]), /isn’t enough to go on yet/], ['they didn’t load', () => Promise.reject(new CoachError('network')), /couldn’t load how your goals went/]] as const)('past goals: %s, so nothing is sent, and the chat still works', async (_, answer, words) => {
  api.past.mockImplementation(answer as () => Promise<string[]>);
  show({ ...open, past: true });
  await screen.findByText(words);
  say('I want to read');
  await screen.findByText('When are you free?');
  expect(api.ask.mock.calls[0]![0].past).toEqual([]);
});

it('past goals: a chat opened again goes on without them', async () => {
  show({ ...talking(ASK), past: true });
  say('On the bus');
  await waitFor(() => expect(api.ask).toHaveBeenCalled());
  expect(api.ask.mock.calls[0]![0].past).toEqual([]);
  expect(api.past).not.toHaveBeenCalled();
});

it('past goals: turned off with one tap', async () => {
  show({ ...open, past: true });
  fireEvent.click(screen.getByRole('button', { name: /Use how my past goals went/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
  await waitFor(() => expect(api.setPast).toHaveBeenCalledWith('s1', false, PAST_VERSION));
  await waitFor(() => expect(screen.queryByLabelText('How your goals went')).toBeNull());
});

// The quiet line: words we leave to the model must still meet a person's number when the model isn't there.
const quiet = () => {
  for (const words of QUIET) expect(screen.getAllByText(words)).toHaveLength(1);
  const line = within(screen.getByRole('group', { name: `Talk to ${DISTRESS_CONTACT.who}` }));
  expect(line.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe(DISTRESS_CONTACT.whatsapp);
  expect(line.getByRole('link', { name: 'Call' }).getAttribute('href')).toBe(DISTRESS_CONTACT.call);
  expect(DISTRESS_CONTACT.whatsapp).not.toContain('?');
};
it.each(FAILURES.flatMap((reason) => [[reason, 'the first message', open], [reason, 'later on', talking(ASK)]] as const))('no answer (%s), %s: the contact is there', async (reason, _, state) => {
  show(state);
  expect(screen.queryByText(QUIET[0])).toBeNull();
  api.ask.mockRejectedValueOnce(new CoachError(reason));
  say('I’m going to end it');
  await screen.findByText(QUIET[0]);
  quiet();
});

/** Every kind of reply, and what it leaves them with. A new kind doesn't compile until it's put here. */
const ENDS: Record<CoachReply['kind'], 'an answer' | 'the line' | 'its own screen'> = {
  ask: 'an answer', plan: 'an answer', step: 'an answer', rest: 'the line', refer: 'an answer', private: 'an answer', unread: 'an answer', stuck: 'the line', distress: 'its own screen', minor: 'its own screen',
};
const NO_ANSWER = (Object.keys(ENDS) as Array<CoachReply['kind']>).filter((kind) => ENDS[kind] === 'the line');
it.each(NO_ANSWER.flatMap((kind) => [[kind, 7], [kind, 0]] as const))('a reply we couldn’t show (%s), with %s answers left: the contact is there', (kind, left) => {
  show(talking({ kind } as CoachReply, left));
  quiet();
});
it.each([['closed', { ...open, open: false }], ['full', { ...open, agreed: null, full: true }]] as const)('%s before they could write: the contact is there', (_, state) => {
  show(state);
  quiet();
});
it('an ordinary chat doesn’t have it', () => {
  show(talking(ASK));
  expect(screen.queryByText(QUIET[0])).toBeNull();
});

// COACH-REPORT -------------------------------------------------------------------------------------------------------
const TAP = 'This answer isn’t right';
const openReport = (reply: CoachReply = ASK) => {
  show({ ...talking(reply), report: true });
  fireEvent.click(screen.getByRole('button', { name: TAP }));
  return within(screen.getByRole('dialog', { name: 'What’s wrong with it?' }));
};

it('not offered: no way to report anywhere', () => {
  for (const reply of [ASK, PLAN]) {
    show(talking(reply));
    expect(screen.queryByRole('button', { name: TAP })).toBeNull();
    cleanup();
  }
});

it('only what the model wrote can be reported, never our own words or the contact', () => {
  const there: Record<CoachReply['kind'], boolean> = { ask: true, plan: true, step: true, rest: true, refer: false, stuck: false, private: false, unread: false, minor: false, distress: false };
  for (const [kind, can] of Object.entries(there)) {
    const reply = kind === 'ask' ? ASK : kind === 'plan' ? PLAN : kind === 'step' ? { kind, say: 'One small thing.', on: '2027-02-11', step: { title: 'Read 1 page', reason: 'It’s small.', schedule: 'daily', days: null, anchor: 'morning', at_time: null } } as const
      : kind === 'rest' ? { kind, say: 'I’m sorry.' } as const : kind === 'refer' ? { kind: 'refer', about: 'religion' } as const : { kind } as CoachReply;
    show({ ...talking(reply), report: true });
    expect([kind, Boolean(screen.queryByRole('button', { name: TAP }))]).toEqual([kind, can]);
    cleanup();
  }
});

it('a reason is needed; the answer goes only with the tick, which starts empty', async () => {
  const sheet = openReport();
  const send = sheet.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  expect(sheet.getAllByRole('radio').map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, false, false]);
  expect((sheet.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  expect(sheet.getByText(/We won’t show your name, so we can’t write back/)).toBeTruthy();
  expect(sheet.getByText(/may still guess it was you/)).toBeTruthy();
  expect(sheet.getByRole('link', { name: 'message Muheez on WhatsApp' }).getAttribute('href')).toBe(DISTRESS_CONTACT.whatsapp);
  fireEvent.click(sheet.getByRole('radio', { name: 'It wasn’t kind' }));
  fireEvent.click(send);
  await screen.findByRole('dialog', { name: 'Thank you' });
  expect(api.report.mock.calls).toEqual([[{ spaceId: 's1', turnId: 't1', reason: 'unkind', line: null, answer: null }]]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  expect(screen.getByText('You told Muheez about this answer.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: TAP })).toBeNull();
});

it('with the tick, exactly the text on the sheet goes, without what they typed', async () => {
  const sheet = openReport(PLAN);
  expect(document.querySelector('blockquote')).toBeNull();
  fireEvent.click(sheet.getByRole('checkbox'));
  const shown = document.querySelector('blockquote')!.textContent!;
  expect(api.report).not.toHaveBeenCalled();
  expect(shown).toBe('A small start.\nGoal: Read more\n1. Read 2 pages (Every day, in the morning). You said the bus is quiet.\n2. Phone away (Every day, after Isha). You said it eats the evening.');
  expect(shown).not.toContain('I want my evenings back');
  fireEvent.click(sheet.getByRole('radio', { name: 'It’s about religion' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(/please ask a scholar or an imam you trust/)).toBeTruthy();
  expect(api.report.mock.calls[0]![0]).toMatchObject({ reason: 'religion', answer: shown });
});

it('their line: private things come out before it goes, and they see what is left', async () => {
  const sheet = openReport();
  fireEvent.click(sheet.getByRole('radio', { name: 'Something else' }));
  fireEvent.change(sheet.getByRole('textbox', { name: 'Anything to add?' }), { target: { value: 'It was long, because I’m on my period' } });
  expect(sheet.getByText(/This is what goes: “It was long”/)).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(api.report).toHaveBeenCalled());
  expect(api.report.mock.calls[0]![0].line).toBe('It was long');
});

it.each([['on the phone', true], ['by the Worker', false]])('distress in their line, heard %s: the contact at once', async (_who, here) => {
  if (!here) api.report.mockResolvedValueOnce('distress');
  const sheet = openReport();
  fireEvent.click(sheet.getByRole('radio', { name: 'It’s wrong' }));
  fireEvent.change(sheet.getByRole('textbox', { name: 'Anything to add?' }), { target: { value: here ? 'I don’t want to be here any more' : 'everything is heavy' } });
  fireEvent.click(sheet.getByRole('button', { name: 'Send' }));
  await screen.findByRole('heading', { name: 'Let’s leave the plan for now' });
  expect(api.report).toHaveBeenCalledTimes(here ? 0 : 1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('under 18 in their line: the coach ends, as in the chat', async () => {
  const sheet = openReport();
  fireEvent.click(sheet.getByRole('radio', { name: 'It’s wrong' }));
  fireEvent.change(sheet.getByRole('textbox', { name: 'Anything to add?' }), { target: { value: 'I’m 15' } });
  fireEvent.click(sheet.getByRole('button', { name: 'Send' }));
  await screen.findByRole('heading', { name: 'The coach is for adults' });
  expect(api.report).not.toHaveBeenCalled();
});

it.each<[ReportFailure, RegExp]>([['network', /Check your connection/], ['today', /sent 10 today/], ['changed', /WMT has been updated/], ['gone', /isn’t here any more/], ['not_signed_in', /sign in again/], ['server', /didn’t go through/]])(
  'not sent (%s): it says so, and what they chose is still there', async (reason, words) => {
    api.report.mockRejectedValueOnce(new ReportError(reason));
    const sheet = openReport();
    fireEvent.click(sheet.getByRole('radio', { name: 'It’s wrong' }));
    fireEvent.change(sheet.getByRole('textbox', { name: 'Anything to add?' }), { target: { value: 'Too long' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Send' }));
    expect(await sheet.findByText(words)).toBeTruthy();
    expect((sheet.getByRole('radio', { name: 'It’s wrong' }) as HTMLInputElement).checked).toBe(true);
    expect((sheet.getByRole('textbox', { name: 'Anything to add?' }) as HTMLTextAreaElement).value).toBe('Too long');
  });
