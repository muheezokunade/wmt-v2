import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../../lib/supabase';
import { queueKey, type QueueItem } from '../../lib/adminMissed';
import { missCard, missItemsKey, type MissItem } from '../../lib/missed';
import { clockOn, leftUndone, missedDayKey, whyLine, type MissedDayPage, type MissedDayTask } from '../../lib/missedDay';
import { overdueKey, type OverdueItem } from '../../lib/overdue';
import { myDayKey, type MyDay } from '../../lib/today';
import { undoMissedKey, type MissedDay } from '../../lib/undoMissed';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// MISSED-DAY-PAGE (Muheez, 23 Dec): "a button that opens onto a page that shows them all of their tasks, the ones they did
// yesterday, the time they logged it, and the ones they left", and the same page for the group's owner and admins.
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const task = (title: string, state: MissedDayTask['state'], more: Partial<MissedDayTask> = {}): MissedDayTask =>
  ({ title, state, must: false, anchor: 'any_time', ...(state === 'left' ? {} : { ticked_at: '2027-03-09T20:34:00Z' }), ...more });
const DAY = '2027-03-09';
const page = (more: Partial<MissedDayPage> = {}): MissedDayPage => ({
  day: DAY, own: true, status: 'missed', reason: 'must', done: 4, total: 5, pct: 80, standard_pct: 80, lock_at: '2027-03-09T22:00:00Z', time_zone: 'Africa/Lagos',
  tasks: [task('Fajr', 'done', { ticked_at: '2027-03-09T04:31:00Z' }), task('Dhikr', 'done'), task('Walk', 'done'), task('Python', 'done', { saved_at: '2027-03-09T21:10:00Z' }), task('Read the Quran', 'left', { must: true })],
  overdue: [], undone: false, excused: false, set_aside: [], owed: { id: 'i1', kind: 'reflection_note' }, ...more,
});

describe('MISSED-DAY-PAGE: why, in words', () => {
  it('names the MUST that was left', () => {
    expect(whyLine(page())).toBe('“Read the Quran” is a MUST, and it wasn’t ticked before 11:00pm.');
    const musts = (n: number) => ['A', 'B', 'C'].slice(0, n).map((t) => task(t, 'left', { must: true }));
    expect(whyLine(page({ tasks: [...musts(2), task('D', 'done')] }))).toBe('“A” and “B” are MUSTs, and they weren’t ticked before 11:00pm.');
    expect(whyLine(page({ tasks: [...musts(3), task('D', 'done')] }))).toBe('3 MUSTs weren’t ticked before 11:00pm. They’re first in the list.');
    // The MUST alone wouldn't have saved the day.
    expect(whyLine(page({ done: 3, pct: 60 }))).toBe('“Read the Quran” is a MUST, and it wasn’t ticked before 11:00pm. A day also needs 80%.');
    expect(whyLine(page({ tasks: [task('D', 'done')] }))).toBe('A MUST was left open when ticking closed.');
  });

  it('under the %, nothing ticked, something overdue, or nothing it can say', () => {
    expect(whyLine(page({ reason: 'under', pct: 60 }))).toBe('A day needs 80%, and this one closed at 60%.');
    expect(whyLine(page({ reason: 'under', pct: 75, standard_pct: 70 }))).toBe('This day closed at 75%, under what a day needed then.');
    expect(whyLine(page({ done: 0, pct: 0 }))).toBe('No actions were ticked before 11:00pm.');
    const overdue: MissedDayPage['overdue'] = [{ kind: 'reflection_note', day: '2027-03-07', to: null }, { kind: 'buddy_note', day: '2027-03-08', to: 'Yusuf' }];
    expect(whyLine(page({ reason: 'overdue', overdue: overdue.slice(0, 1) }))).toBe('Your voice note for Sun 7 Mar was overdue when ticking closed, so the day didn’t count.');
    expect(whyLine(page({ reason: 'overdue', overdue }))).toBe('Your voice note for Sun 7 Mar and your voice note to Yusuf for Mon 8 Mar were overdue when ticking closed, so the day didn’t count.');
    expect(whyLine(page({ reason: 'overdue', overdue: overdue.slice(0, 1), own: false }))).toBe('A voice note for Sun 7 Mar was overdue when ticking closed, so the day didn’t count.');
    expect(whyLine(page({ reason: 'overdue', overdue: [{ kind: 'membership_fee', day: '2027-03-07', to: null }] }))).toBe('Your membership fee was overdue when ticking closed, so the day didn’t count.');
    expect(whyLine(page({ reason: 'overdue' }))).toBe('Something was overdue when ticking closed, so the day didn’t count.');
    expect(whyLine(page({ reason: null }))).toBeNull();
  });

  it('times are on the group’s clock, with the date when it isn’t the same day', () => {
    expect(clockOn('2027-03-09T20:34:00Z', page())).toBe('9:34pm');
    expect(clockOn('2027-03-09T23:10:00Z', page())).toBe('12:10am Wed 10 Mar');
    expect(clockOn('2027-03-09T20:34:00Z', page({ time_zone: 'America/New_York' }))).toBe('3:34pm');
  });

  it('a MUST comes first, then the order of the day', () => {
    const tasks = [task('Evening', 'left', { anchor: 'evening' }), task('Early', 'left', { anchor: 'at_time', at_time: '05:20' }), task('MUST at 9', 'left', { must: true, anchor: 'at_time', at_time: '21:00' }), task('Did', 'done')];
    expect(leftUndone(page({ tasks })).map((t) => t.title)).toEqual(['MUST at 9', 'Early', 'Evening']);
  });
});

function openMine(answer: MissedDayPage | null, day = DAY) {
  const view = renderApp(`/today/missed/${day}`);
  view.queryClient.setQueryData(missedDayKey(TEST_SPACE.id, day, null), answer);
  return view;
}
const rows = (name: RegExp) => within(screen.getByRole('region', { name })).getAllByRole('listitem').map((r) => r.textContent);

describe('MISSED-DAY-PAGE: my own day', () => {
  it('the score and why, what was left first, then what was done and when, and the voice note', async () => {
    openMine(page());
    expect(await screen.findByRole('heading', { name: 'What happened' })).toBeTruthy();
    expect(screen.getByText('4 of 5 done')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'MISSED' }).textContent).toContain('80%');
    expect(rows(/^Left undone · 1/)).toEqual(['Read the QuranMUST']);
    expect(rows(/^Done · 4/)).toEqual(['5:31amFajr', '9:34pmDhikr', '9:34pmWalk', '9:34pmPythonsaved at 10:10pm']);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Left undone · 1', 'Done · 4']);
    expect(screen.getByRole('link', { name: 'Send voice note' }).getAttribute('href')).toBe('/today/item/i1');
  });

  it('a tick after the close is with what was left, and says so', async () => {
    openMine(page({ tasks: [task('Read the Quran', 'late', { must: true, ticked_at: '2027-03-09T22:20:00Z' }), task('Dhikr', 'done')] }));
    expect(await screen.findByText('Ticked at 11:20pm, after ticking closed, so it didn’t count')).toBeTruthy();
    expect(rows(/^Done · 1/)).toEqual(['9:34pmDhikr']);
  });

  it('nothing ticked; a day undone or pardoned since; nothing owed any more', async () => {
    const { queryClient } = openMine(page({ status: 'pardoned', undone: true, owed: null, done: 0, pct: 0, tasks: [task('Read the Quran', 'left', { must: true })] }));
    // Said once: no empty "Done" under it.
    expect(await screen.findByText('No actions were ticked before 11:00pm.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /^Done/ })).toBeNull();
    expect(screen.getByText('An admin undid this since, so it no longer counts as missed.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Send voice note' })).toBeNull();
    act(() => void queryClient.setQueryData(missedDayKey(TEST_SPACE.id, DAY, null), page({ status: 'pardoned', undone: false })));
    expect(await screen.findByText('It was pardoned since, so it no longer counts as missed.')).toBeTruthy();
  });

  it('excused days read as they do on Today, to the member', async () => {
    openMine(page({ excused: true, set_aside: [{ title: 'Fast on Mondays', why: 'excused' }], tasks: [task('Fajr', 'done', { builtin: 'fajr' })] }));
    expect(await screen.findByText('Remember Allaah')).toBeTruthy();
    expect(rows(/^Set aside · 1/)).toEqual(['Fast on Mondays']);
    expect(screen.getByText('These didn’t count that day. Only you see them here.')).toBeTruthy();
  });

  it.each([['a day that wasn’t missed, or isn’t theirs', DAY], ['an address that isn’t a day', 'soon']])('%s: nothing to show, and no reason', async (_, day) => {
    openMine(null, day);
    expect(await screen.findByText('There’s nothing to show for this day. Only a day that counted as missed has a page.')).toBeTruthy();
  });
});

describe('MISSED-DAY-PAGE: the ways to it', () => {
  const NOW = Date.now();
  const yesterday = new Date(NOW - 86_400_000).toISOString().slice(0, 10);
  const note: MissItem = {
    id: 'i1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: yesterday, kind: 'reflection_note', due_at: new Date(NOW + 3_600_000).toISOString(),
    min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null, member: { first_name: 'Amina', gender: 'sister' },
  };
  const today: MyDay = {
    day: new Date(NOW).toISOString().slice(0, 10), now: new Date(NOW).toISOString(), lock_at: new Date(NOW + 7_200_000).toISOString(), time_zone: 'UTC', standard_pct: 80,
    tasks: [{ id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith', done: false }],
    result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 0, best_streak: 20 }, week: { on_track: 1, closed: 2 }, family: null, has_goals: true, plan_month: null,
  };
  const owed: OverdueItem = { id: 'i1', kind: 'reflection_note', day: yesterday, due_at: new Date(NOW - 3_600_000).toISOString(), status: 'open', submitted_via: null, note: null, amount_kobo: null, member_first_name: null, after_trial: null };
  function openToday(items: MissItem[], blocking: OverdueItem[]) {
    const { queryClient } = renderApp('/today');
    queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
    queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), items);
    queryClient.setQueryData(overdueKey(TEST_SPACE.id, TEST_USER.id), blocking);
  }

  it('Today’s card stays short: the voice note, and See what happened', async () => {
    openToday([note], []);
    const card = await screen.findByRole('region', { name: 'Next step' });
    expect(within(card).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]).slice(0, 2))
      .toEqual([['Send voice note', '/today/item/i1'], ['See what happened', `/today/missed/${yesterday}`]]);
    expect(within(card).getByText(/^You missed yesterday\. Send your voice note by /)).toBeTruthy();
  });

  it('and once it’s overdue', async () => {
    openToday([], [owed]);
    const alert = await screen.findByRole('region', { name: 'Ticking is paused' });
    expect(within(alert).getByRole('link', { name: 'See what happened' }).getAttribute('href')).toBe(`/today/missed/${yesterday}`);
  });

  it('never for a buddy’s day or the fee', async () => {
    expect(missCard([{ ...note, kind: 'buddy_note', member_id: 'u2' }], 'UTC', NOW)).not.toHaveProperty('see');
    openToday([], [{ ...owed, kind: 'buddy_note', member_first_name: 'Yusuf' }]);
    expect(within(await screen.findByRole('region', { name: 'Ticking is paused' })).queryByRole('link', { name: 'See what happened' })).toBeNull();
  });

  it('on the voice note itself, if it’s for my own day', async () => {
    const { queryClient } = renderApp('/today/item/i1');
    queryClient.setQueryData(['miss-item', 'i1'], note);
    expect((await screen.findByRole('link', { name: 'See what happened' })).getAttribute('href')).toBe(`/today/missed/${yesterday}`);
    act(() => void queryClient.setQueryData(['miss-item', 'i1'], { ...note, kind: 'buddy_note', member_id: 'u2' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'See what happened' })).toBeNull());
  });
});

/** A stand-in for the database that notes every table read, and answers the page's one function. */
function watch(answer: () => { data: unknown; error: unknown }) {
  const tables: string[] = [];
  const asked: Array<Record<string, unknown>> = [];
  // Everything else never answers, as in the other tests without a database.
  const nothing: unknown = new Proxy(() => undefined, { get: (_, k) => (k === 'then' ? () => undefined : () => nothing), apply: () => nothing });
  vi.spyOn(client, 'supabase').mockImplementation(() => new Proxy({} as ReturnType<typeof client.supabase>, {
    get: (_, k) => {
      if (k === 'from') return (table: string) => { tables.push(table); return nothing; };
      if (k === 'rpc') return (name: string, args: Record<string, unknown>) => { if (name !== 'missed_day_page') return nothing; asked.push(args); return Promise.resolve(answer()); };
      return nothing;
    },
  }));
  return { tables, asked };
}
const FORBIDDEN = ['goals', 'tasks', 'task_days', 'day_results'];

describe('MISSED-DAY-PAGE: an owner or admin', () => {
  const item: QueueItem = {
    id: 'q1', owner_id: 'm1', member_id: 'm1', day: DAY, kind: 'reflection_note', due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'submitted', note: null,
    submitted_at: '2027-03-10T07:40:00Z', bailed_at: null, confirmed_at: null, file_id: null, owner: { first_name: 'Halimah', time_zone: 'Africa/Lagos' }, member: { first_name: 'Halimah' }, file: null, pct: 80,
  };
  const missedRow: MissedDay = { day: DAY, pct: 80, reason: 'must', blocked: false, must_missed: true, pardon_open: false, own: false, member: { id: 'm1', first_name: 'Halimah' } };
  const forAdmin: MissedDayPage = { ...page({ own: false }), first_name: 'Halimah' };
  for (const k of ['undone', 'excused', 'set_aside', 'owed'] as const) delete forAdmin[k];
  function openQueue(reason: MissedDay['reason'] = 'must', role: 'admin' | 'member' = 'admin') {
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role }] });
    view.queryClient.setQueryData(queueKey(TEST_SPACE.id), { items: [item], blocked3: [] });
    view.queryClient.setQueryData(undoMissedKey(TEST_SPACE.id), { undone: [], missed: [{ ...missedRow, reason: reason ?? null }] });
    return view;
  }

  it.each([['must', ': a MUST was left open'], ['overdue', ': something was overdue'], ['under', ': not enough was done'], [null, '']] as const)('WHY-MISSED: the row and the open item say why: %s', async (reason, words) => {
    openQueue(reason);
    expect(await screen.findByText(`Missed Tue 9 Mar (scored 80%)${words} · 1 item`)).toBeTruthy();
    expect(screen.getByRole('heading', { name: `Missed Tue 9 Mar (scored 80%)${words}` })).toBeTruthy();
  });

  it('from the row or the open item, the same page, read only, asked for once, with neither who nor which day in the address', async () => {
    const seen = watch(() => ({ data: forAdmin, error: null }));
    const { router } = openQueue();
    const user = userEvent.setup();
    const links = await screen.findAllByRole('link', { name: 'See what happened: Halimah, Tue 9 Mar' });
    expect(links).toHaveLength(2);
    await user.click(links[0]!);
    expect(await screen.findByText('“Read the Quran” is a MUST, and it wasn’t ticked before 11:00pm.')).toBeTruthy();
    expect(screen.getByText('Halimah · Tue 9 Mar')).toBeTruthy();
    expect(router.state.location.pathname + router.state.location.search).toBe('/admin/missed-days/day');
    expect(screen.queryByRole('link', { name: 'Send voice note' })).toBeNull();
    expect(seen.asked).toEqual([{ p_space: TEST_SPACE.id, p_day: DAY, p_member: 'm1' }]);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findAllByRole('link', { name: /^See what happened/ })).toHaveLength(2);
  });

  it('Back brings the same list back: the filter, the place and the row they opened; opened afresh, it starts afresh', async () => {
    watch(() => ({ data: forAdmin, error: null }));
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const { router } = openQueue();
    const user = userEvent.setup();
    const all = () => screen.findByRole('button', { name: /^All 1$/ });
    await user.click(await all());
    for (const which of [0, 1]) { // the row's, then the open item's
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(551 + which);
      await user.click((await screen.findAllByRole('link', { name: /^See what happened/ }))[which]!);
      await screen.findByText(/is a MUST, and it wasn’t ticked/); // the list has a Back of its own
      await user.click(screen.getByRole('button', { name: 'Back' }));
      expect((await all()).getAttribute('aria-pressed')).toBe('true');
      const links = screen.getAllByRole('link', { name: /^See what happened/ });
      await waitFor(() => expect(document.activeElement).toBe(links[which]));
      expect(scrolled).toHaveBeenCalledWith(0, 551 + which);
      // It stays there: the page title doesn't take focus a moment later, as it does on every other move.
      await act(() => new Promise((done) => setTimeout(done, 60)));
      expect(document.activeElement).toBe(links[which]);
      expect(router.state.location.search).toBe('');
    }
    await act(() => router.navigate('/today'));
    await act(() => router.navigate('/admin/missed-days'));
    expect((await all()).getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('[data-back-here]')).toBeNull();
  });

  it('a member who types the address reads nothing, and nothing is asked', async () => {
    const seen = watch(() => ({ data: forAdmin, error: null }));
    const { router } = renderApp('/today');
    await act(() => router.navigate('/admin/missed-days/day', { state: { member: 'm1', name: 'Halimah', day: DAY } }));
    expect(await screen.findByText('Only the group owner and admins can see a member’s missed day.')).toBeTruthy();
    expect(seen.asked).toEqual([]);
  });
});

describe('MISSED-DAY-PAGE: one source only', () => {
  // The answer leaves out what an admin mustn't see. Read from the tables instead, even as a fallback, it wouldn't.
  it.each([['an answer', { data: page(), error: null }], ['nothing', { data: null, error: null }], ['a failure', { data: null, error: { message: 'down' } }]])('neither way in reads goals, tasks, ticks or results from the tables: %s', async (_, reply) => {
    const seen = watch(() => reply);
    const mine = renderApp(`/today/missed/${DAY}`);
    await waitFor(() => expect(seen.asked).toHaveLength(1));
    if (reply.error) expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    mine.unmount();
    const theirs = renderApp('/admin/missed-days/day', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    await act(() => theirs.router.navigate('/admin/missed-days/day', { state: { member: 'm1', name: 'Halimah', day: DAY } }));
    await waitFor(() => expect(seen.asked).toHaveLength(2));
    if (reply.error) expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(seen.tables.filter((t) => FORBIDDEN.includes(t))).toEqual([]);
  });

  it('and its own files read no table at all', () => {
    for (const file of ['src/lib/missedDay.ts', 'src/routes/missed/MissedDay.tsx', 'src/routes/missed/MissedDayView.tsx', 'src/routes/admin/MemberMissedDay.tsx']) {
      const code = readFileSync(file, 'utf8');
      expect(code, file).not.toMatch(/\.from\(/);
      expect([...code.matchAll(/\.rpc\('([^']+)'/g)].map((m) => m[1]), file).toEqual(file.endsWith('missedDay.ts') ? ['missed_day_page'] : []);
    }
  });
});

// ADMIN-WORDS (Reviewer, #830 29 Dec 18:34): from the prayers' start date, a day under the standard can have every prayer
// ticked and none of her own actions. "Nothing was ticked" would sit above "Prayers · 5 of 5": untrue, and it hurts.
describe('ADMIN-WORDS: all five prayers, none of her three actions', () => {
  const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
  const fivePrayersNoActions = (own: boolean): MissedDayPage => page({
    own, reason: 'under', done: 0, total: 3, pct: 0,
    ...(own ? { prayers: { due: 5, done: 5, left: [], compulsory: true } } : {}),
    tasks: [
      ...(own ? PRAYERS.map((p) => task(p, 'done', { builtin: p })) : []),
      task('Dhikr', 'left'), task('Walk', 'left'), task('Python', 'left'),
    ],
  });

  it('her own page says no actions were ticked, above her five prayers', async () => {
    openMine(fivePrayersNoActions(true));
    expect(await screen.findByText('No actions were ticked before 11:00pm.')).toBeTruthy();
    expect(screen.getByText('Prayers · 5 of 5')).toBeTruthy();
    expect(screen.queryByText(/Nothing was ticked/)).toBeNull();
  });

  it('her prayers are in the day’s order, Fajr to Isha, the ones left first', async () => {
    const shuffled = (own: boolean): MissedDayPage => ({ ...fivePrayersNoActions(own), tasks: [
      task('Asr', 'done', { builtin: 'asr' }), task('Fajr', 'done', { builtin: 'fajr' }), task('Isha', 'left', { builtin: 'isha' }),
      task('Dhuhr', 'done', { builtin: 'dhuhr' }), task('Maghrib', 'left', { builtin: 'maghrib' }), task('Dhikr', 'left'),
    ], prayers: { due: 5, done: 3, left: ['maghrib', 'isha'], compulsory: true } });
    openMine(shuffled(true));
    expect(await screen.findByText(/^Prayers ·/)).toBeTruthy();
    const list = screen.getByText(/^Prayers ·/).closest('section')!.querySelectorAll('li');
    expect([...list].map((li) => /Fajr|Dhuhr|Asr|Maghrib|Isha/.exec(li.textContent ?? '')?.[0])).toEqual(['Maghrib', 'Isha', 'Fajr', 'Dhuhr', 'Asr']);
  });

  it('an admin’s page says the same, and shows no prayer', async () => {
    const theirs = renderApp('/admin/missed-days/day', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    theirs.queryClient.setQueryData(missedDayKey(TEST_SPACE.id, DAY, 'm1'), fivePrayersNoActions(false));
    await act(() => theirs.router.navigate('/admin/missed-days/day', { state: { member: 'm1', name: 'Halimah', day: DAY } }));
    expect(await screen.findByText('No actions were ticked before 11:00pm.')).toBeTruthy();
    expect(screen.queryByText(/Prayers ·/)).toBeNull();
    expect(screen.queryByText(/Nothing was ticked/)).toBeNull();
  });
});
