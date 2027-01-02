import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankSteps, closeAction, exampleSteps, newAction, openAction, stepsSpan, type StepsDraft } from '../../lib/goalSteps';
import { GoalSteps } from './GoalSteps';

afterEach(() => vi.restoreAllMocks());

const JAN = '2027-01-01';
const at = (day: string) => stepsSpan(JAN, 'Africa/Lagos', new Date(`${day}T12:00:00Z`));

function open(props: Partial<Parameters<typeof GoalSteps>[0]> = {}, entries = ['/goals', '/goals/new'], initialIndex?: number) {
  const onKeep = vi.fn<(d: StepsDraft | null) => void>();
  const onSave = vi.fn<(d: StepsDraft) => Promise<void>>().mockResolvedValue(undefined);
  const onLeave = vi.fn();
  const router = createMemoryRouter([
    { path: '/goals', element: <p>Goals</p> },
    { path: '/goals/new', element: <GoalSteps kept={null} start={blankSteps(JAN)} span={at('2027-01-02')} sister={false} onKeep={onKeep} onSave={onSave} onLeave={onLeave} {...props} /> },
  ], { initialEntries: entries, ...(initialIndex === undefined ? {} : { initialIndex }) });
  render(<RouterProvider router={router} />);
  return { router, onKeep, onSave, onLeave };
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const plain = (el: Element | null) => (el?.textContent ?? '').replace(/\u00a0/g, ' ');

describe('a goal in three steps', () => {
  it('from nothing to saved: the dates follow each other, the target is every tick, and the saved page shows the first day', async () => {
    const { onSave, onKeep, router } = open();
    press('Next: break it into actions');
    expect(screen.getByRole('alert').textContent).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('My goal'));
    fireEvent.change(screen.getByLabelText('My goal'), { target: { value: 'Build and test my new product' } });
    press('Next: break it into actions');
    await title('Break it into actions');
    expect(document.activeElement?.tagName).toBe('H1');
    expect(screen.getByText('Actions').getAttribute('aria-current')).toBe('step');

    press('Add your first action');
    await title('First action');
    fireEvent.change(screen.getByLabelText('What will you do?'), { target: { value: 'Market research' } });
    fireEvent.click(screen.getByRole('radio', { name: 'A few days' }));
    expect(plain(screen.getByText(/You’ll tick this on/))).toBe('You’ll tick this on 5 days, from Sun 3 Jan to Thu 7 Jan.');
    press('Add action');
    await title('Break it into actions');

    press('Add the next action');
    await title('Next action');
    // What can wait for the one before, does.
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^After “Market research”/ }).checked).toBe(true);
    fireEvent.change(screen.getByLabelText('What will you do?'), { target: { value: 'Build the prototype' } });
    fireEvent.click(screen.getByRole('radio', { name: 'A few days' }));
    press('One day more');
    press('Add action');
    await title('Break it into actions');
    expect(plain(screen.getByRole('button', { name: /^2?Build the prototype/ }))).toContain('Starts after “Market research” · Fri 8 Jan');

    press('Next: see my plan');
    await title('Here’s your plan');
    expect(screen.getByText('Reached when all 11 ticks are done')).toBeTruthy();
    expect(plain(screen.getByText('Build the prototype').closest('li'))).toContain('Fri 8 Jan to Wed 13 Jan');
    press('Save my goal');
    await title('Your goal is saved');
    const sent = onSave.mock.calls[0]![0];
    expect(sent).toMatchObject({ title: 'Build and test my new product', planned: true, target_value: 11, month: JAN });
    expect(sent.actions.map((a) => [a.title, a.run, a.after])).toEqual([['Market research', 5, null], ['Build the prototype', 6, sent.actions[0]!.key]]);
    expect(onKeep).toHaveBeenLastCalledWith(null);
    expect(within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Market researchTick it when it’s done']);
    expect(plain(screen.getByText(/Up next/))).toBe('Up next: Build the prototype, Fri 8 Jan');
    expect(router.state.location.search).toBe('?step=saved');
  });

  it('a save that fails keeps everything and says why; Back after saving leaves', async () => {
    const onSave = vi.fn<(d: StepsDraft) => Promise<void>>().mockRejectedValueOnce(new Error('No connection. Check your internet and try again.')).mockResolvedValue(undefined);
    const { onKeep, onLeave, router } = open({ start: exampleSteps(JAN), onSave }, ['/goals', '/goals/new', '/goals/new?step=plan']);
    await title('Here’s your plan');
    press('Save my goal');
    expect((await screen.findByRole('alert')).textContent).toContain('No connection');
    // Kept with its own id, so the same goal sent again is never a second one.
    const id = onKeep.mock.lastCall![0]!.new_id;
    expect(id).toBeTruthy();
    press('Save my goal');
    await title('Your goal is saved');
    expect(onSave.mock.calls.map(([d]) => d.new_id)).toEqual([id, id]);
    expect(onLeave).not.toHaveBeenCalled();
    await act(() => router.navigate(-1));
    await waitFor(() => expect(onLeave).toHaveBeenCalled());
  });

  it('Back goes back a step, and an address for a step that isn’t ready falls back', async () => {
    const { onLeave, router } = open({ start: exampleSteps(JAN) });
    press('Next: break it into actions');
    await title('Break it into actions');
    press('Next: see my plan');
    await title('Here’s your plan');
    await act(() => router.navigate(-1));
    await title('Break it into actions');
    press('Back');
    await title('Set your big goal');
    press('Back');
    expect(onLeave).toHaveBeenCalled();
  });
  it.each(['actions', 'action', 'plan', 'saved'])('nothing written yet and ?step=%s: nothing breaks', async (step) => {
    open({}, [`/goals/new?step=${step}`]);
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.queryByText('Your goal is saved')).toBeNull();
    expect(screen.queryByText('Here’s your plan')).toBeNull();
  });

  it('what they’d begun is kept, half an action too, and can be started again', async () => {
    const kept = exampleSteps(JAN);
    const { onKeep } = open({ kept: { ...kept, open: { ...kept.actions[1]!, title: 'Build the first' } } }, ['/goals/new?step=action']);
    await title('Change this action');
    expect(screen.getByLabelText<HTMLTextAreaElement>('What will you do?').value).toBe('Build the first');
    fireEvent.change(screen.getByLabelText(/^How much each time/), { target: { value: '1 hour' } });
    expect(onKeep.mock.lastCall![0]!.open).toMatchObject({ title: 'Build the first', target: '1 hour' });
    press('Back');
    await title('Break it into actions');
    expect(screen.getByText('We kept what you’d started.')).toBeTruthy();
    press('Start again');
    await title('Set your big goal');
    expect(onKeep).toHaveBeenLastCalledWith(null);
    expect(screen.getByLabelText<HTMLTextAreaElement>('My goal').value).toBe('');
  });

  it('opened at a later step with nothing written, it stays on the goal until they go on', async () => {
    for (const step of ['actions', 'plan', 'saved']) {
      const { router } = open({}, [`/goals/new?step=${step}`]);
      await waitFor(() => expect(router.state.location.search).toBe(''));
      for (const words of ['Run', 'Run 5k every week']) {
        fireEvent.change(screen.getByLabelText('My goal'), { target: { value: words } });
        await title('Set your big goal');
      }
      cleanup();
    }
  });

  it('starting again from the list is the first step, in the address too', async () => {
    const kept = { ...blankSteps(JAN), title: 'Learn to cook' };
    const { router } = open({ kept }, ['/goals/new?step=actions']);
    await title('Break it into actions');
    press('Start again');
    await waitFor(() => expect(router.state.location.search).toBe(''));
    fireEvent.change(screen.getByLabelText('My goal'), { target: { value: 'Run 5k' } });
    await title('Set your big goal');
  });

  it('a half-written action is a row of its own, goes on where it was, and another being opened doesn’t wipe it', async () => {
    const { onSave, onKeep } = open({ kept: { ...exampleSteps(JAN) } }, ['/goals/new?step=actions']);
    const words = (value: string) => fireEvent.change(screen.getByLabelText('What will you do?'), { target: { value } });
    const row = (name: RegExp) => screen.getByRole('button', { name });
    const list = () => title('Break it into actions');
    await list();
    expect(screen.queryByText('Not finished')).toBeNull();
    press('Add the next action');
    await title('Next action');
    press('Back'); // nothing written: nothing to show
    await list();
    expect(screen.queryByText('Not finished')).toBeNull();
    press('Add the next action');
    await title('Next action');
    words('Ask three people');
    fireEvent.click(screen.getByRole('radio', { name: 'Weekdays' }));
    press('Back');
    await list();
    expect(plain(row(/Ask three people/))).toBe('5Ask three peopleNot finished');

    // Another one opened, and changed, and left: both wait, and the one in the plan still reads as the plan has it.
    fireEvent.click(row(/^Market research/));
    await title('Change this action');
    words('Market research, twice');
    press('Back');
    await list();
    expect(screen.getAllByText('Not finished')).toHaveLength(1);
    expect(plain(row(/^Market research/))).not.toContain('twice');
    expect(onKeep.mock.lastCall![0]!.half).toHaveLength(1);

    // And another, opened and left as it was.
    fireEvent.click(row(/Read about business/));
    await title('Change this action');
    press('Back');
    await list();
    expect(screen.getAllByText('Not finished')).toHaveLength(1);

    // The plan is what has been added, and isn't held up.
    press('Next: see my plan');
    await title('Here’s your plan');
    expect(screen.queryByText(/Ask three people/)).toBeNull();
    press('Change something');
    await list();

    fireEvent.click(row(/Ask three people/));
    await title('Next action');
    expect(screen.getByLabelText<HTMLTextAreaElement>('What will you do?').value).toBe('Ask three people');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Weekdays' }).checked).toBe(true);
    press('Add action');
    await list();
    expect(screen.queryByText('Not finished')).toBeNull();
    fireEvent.click(row(/^Market research/));
    await title('Change this action');
    expect(screen.getByLabelText<HTMLTextAreaElement>('What will you do?').value).toBe('Market research, twice');
    press('Save action');
    await list();
    press('Next: see my plan');
    await title('Here’s your plan');
    press('Save my goal');
    await title('Your goal is saved');
    const sent = onSave.mock.lastCall![0];
    expect(sent.actions.map((a) => a.title)).toEqual(['Market research, twice', 'Build the prototype', 'Test it with one person', 'Read about business', 'Ask three people']);
    expect([sent.open, sent.half]).toEqual([undefined, undefined]);
  });

  it('a half-written one can be removed; with nothing else there, it’s the list', async () => {
    const kept = { ...blankSteps(JAN), title: 'Learn to cook', open: newAction({ title: 'Buy a pan' }) };
    open({ kept }, ['/goals/new?step=actions']);
    await title('Break it into actions');
    expect(screen.queryByText('Start with the first thing')).toBeNull();
    press('Next: see my plan');
    expect(screen.getByRole('alert').textContent).toBe('Add at least one action.');
    fireEvent.click(screen.getByRole('button', { name: /Buy a pan/ }));
    await title('First action');
    press('Remove this action');
    await title('Break it into actions');
    expect(screen.getByText('Start with the first thing')).toBeTruthy();
    press('Add your first action');
    await title('First action');
    expect(screen.queryByRole('button', { name: 'Remove this action' })).toBeNull();
  });

  it('a half-written one whose action before it has gone starts on the first day', () => {
    const first = newAction({ title: 'One', run: 3 }), second = newAction({ title: 'Two', run: 2, after: first.key });
    const draft = { ...blankSteps(JAN), title: 'Goal', actions: [first], open: second };
    expect(openAction(draft, second).open!.after).toBe(first.key);
    const gone = closeAction({ ...draft, half: [second], open: first }, first.key, []);
    expect(gone.half).toEqual([second]);
    expect(openAction(gone, second).open!.after).toBeNull();
  });

  it('each page has its own buttons at the foot and its own Back, so a second quick tap isn’t for the next page', async () => {
    open({ kept: { ...exampleSteps(JAN) } }, ['/goals/new?step=actions']);
    const before = ['Next: see my plan', 'Back'].map((name) => screen.getByRole('button', { name }));
    press('Next: see my plan');
    await title('Here’s your plan');
    before.forEach((button) => expect(button.isConnected).toBe(false));
  });

  it('removing one: what followed it follows what it followed', async () => {
    const { onKeep } = open({ start: exampleSteps(JAN) }, ['/goals/new?step=actions']);
    press(/^2?Build the prototype/);
    await title('Change this action');
    press('Remove this action');
    await title('Break it into actions');
    expect(onKeep.mock.lastCall![0]!.actions.map((a) => a.title)).toEqual(['Market research', 'Test it with one person', 'Read about business']);
    expect(plain(screen.getByRole('button', { name: /^2?Test it/ }))).toContain('Starts after “Market research” · Fri 8 Jan');
  });

  it('no days left in the month is said, and can’t be added', async () => {
    open({ start: exampleSteps(JAN), span: at('2027-01-27') }, ['/goals/new?step=actions']);
    expect(plain(screen.getByRole('button', { name: /^2?Build the prototype/ }))).toContain('no days left');
    press('Next: see my plan');
    const cut = 'January ends before “Market research” is done, so nothing can follow it. Give it fewer days.';
    expect(screen.getByRole('alert').textContent).toBe(cut);
    expect(document.activeElement?.textContent).toContain('Market research');
    press(/^2?Build the prototype/);
    await title('Change this action');
    expect(screen.getByText(cut)).toBeTruthy();
    press('Save action');
    expect(screen.getByRole('alert').textContent).toBe(cut);
    press('Back');
    await title('Break it into actions');
    // Alone it can be saved, and says how many of its days it gets.
    press(/^1?Market research/);
    await title('Change this action');
    press('One day more');
    expect(plain(screen.getByText(/You’ll tick this on/))).toBe('You’ll tick this on 4 days, from Thu 28 Jan to Sun 31 Jan. The month ends before all your days are done.');
  });

  it('counting a number asks for it, and then what one tick counts as; excused days are only a sister’s', async () => {
    const start = exampleSteps(JAN);
    open({ start, sister: true });
    fireEvent.click(screen.getByRole('radio', { name: /^I’ve reached a number/ }));
    press('Next: break it into actions');
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Number' }), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('What are you counting?'), { target: { value: 'pages' } });
    press('Next: break it into actions');
    await title('Break it into actions');
    press(/^1?Market research/);
    await title('Change this action');
    press('Add a time of day, a MUST or excused days');
    expect(screen.getByLabelText('Each tick counts as')).toBeTruthy();
    expect(screen.getByText('Skip on excused days')).toBeTruthy();
    press('Save action');
    await title('Break it into actions');
    press('Next: see my plan');
    await title('Here’s your plan');
    expect(screen.getByText('Reached at 60 pages')).toBeTruthy();
  });
  it('a brother isn’t asked about excused days, and a planned goal doesn’t ask what a tick counts as', async () => {
    open({ start: exampleSteps(JAN) }, ['/goals/new?step=actions']);
    press(/^1?Market research/);
    await title('Change this action');
    press('Add a time of day or make it a MUST');
    expect(screen.queryByText('Skip on excused days')).toBeNull();
    expect(screen.queryByLabelText('Each tick counts as')).toBeNull();
  });
});
