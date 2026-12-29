// QURAN-PLAN (Focus part 3): the plan's screens over a pretend server, with the build switch on.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';
import { pagesADay, replanChoices, surahOfPage, type QuranPlan, type QuranPlanState } from '../../lib/quranPlan';

const server = vi.hoisted(() => ({ calls: [] as Array<{ name: string; args: Record<string, unknown> }>, data: null as unknown, fail: '' }));
vi.mock('../../lib/quranPlan', async (original) => ({ ...(await original<object>()), quranPlanEnabled: true }));
vi.mock('../../lib/quran', async (original) => {
  const real = await original<typeof import('../../lib/quran')>();
  return { ...real, writeQuran: async (name: string, args: Record<string, unknown>) => { server.calls.push({ name, args }); if (server.fail === name) throw new Error('Failed to fetch'); return structuredClone(server.data); } };
});

const RAMADAN = { year: 1448, starts_on: '2027-02-08', ends_on: '2027-03-08', days: 29, started: false };
function plan(over: Partial<QuranPlan> = {}): QuranPlan {
  return {
    id: 'plan', finish: 'ramadan', split: false, action: 'series', from_page: 134, starts_on: '2027-01-07',
    page: 139, left: 466, first_day: '2027-02-08', last_day: '2027-03-08', days: 29, planned: 17, finished: false, finished_on: null,
    day_no: 1, from: 134, share: 17, read: 5, parts: [], ...over,
  };
}
const state = (p: QuranPlan | null): QuranPlanState => ({ day: '2027-01-07', page: p?.page ?? 134, left: p?.left ?? 471, ramadan: RAMADAN, plan: p, action_title: "Read the Qur'an" });
beforeEach(() => { server.calls.length = 0; server.fail = ''; server.data = state(null); });

describe('QURAN-PLAN: the words', () => {
  it('takes the surah from the Mushaf\'s own page table, and rounds the pages a day up', () => {
    expect(surahOfPage(134)).toBe('Al-An\'am');
    expect(surahOfPage(151)).toBe('Al-A\'raf');
    expect(pagesADay(471, 29)).toBe(17);
  });
});

describe('QURAN-PLAN: the screens', () => {
  it('chooses This Ramadan, expected 8 February; Start today says how many pages a day and when it\'s finished', async () => {
    const user = userEvent.setup();
    renderApp('/grow/quran/plan');
    expect(await screen.findByRole('radio', { name: /This Ramadan.*expected Monday 8 February.*about 17 pages a day/ })).toBeTruthy();
    expect(screen.getByText('About 8 pages a day, finished by 8 March.')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: 'Read it after the prayers' }));
    await user.click(screen.getByRole('button', { name: 'Start on 1 Ramadan' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'start_quran_plan')?.args).toMatchObject({ p_finish: 'ramadan', p_now: false, p_split: true }));
  });

  it('today: pages from the khatm place, in the Mushaf at the page they\'re on', async () => {
    server.data = state(plan());
    renderApp('/grow/quran/plan');
    expect(await screen.findByText('Day 1 of 29')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pages 134 to 150' })).toBeTruthy();
    expect(screen.getByText(/17 pages · 5 read · Surah Al-An'am/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue at page 139' }).getAttribute('href')).toBe('/grow/quran/read?page=139');
    expect(screen.getByText('Page 139 of 604')).toBeTruthy();
  });

  it('in five parts, set at the start of the day: a half-read part says "1 of 4 read"', async () => {
    server.data = state(plan({ split: true, parts: [{ n: 1, from: 134, to: 137, pages: 4, read: 4 }, { n: 2, from: 138, to: 141, pages: 4, read: 1 },
      { n: 3, from: 142, to: 144, pages: 3, read: 0 }, { n: 4, from: 145, to: 147, pages: 3, read: 0 }, { n: 5, from: 148, to: 150, pages: 3, read: 0 }] }));
    renderApp('/grow/quran/plan');
    expect(await screen.findByText('Pages 138 to 141 · 1 of 4 read')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Read after Dhuhr: page 139' })).toBeTruthy();
  });

  it('the days left take more: one line, with no reason, and only the member sees it', async () => {
    server.data = state(plan({ page: 151, left: 454, day_no: 4, from: 151, share: 18, read: 0 }));
    renderApp('/grow/quran/plan');
    expect((await screen.findByRole('region', { name: 'Only you see this' })).textContent)
      .toBe('iThe days left take 18 pages instead of 17, so you still finish on Monday 8 March. Only you see this.');
  });

  it('an excused day waits with no pages; after the finish day, Change the finish day comes first', async () => {
    server.data = state(plan({ excused: true, share: undefined, read: 0 }));
    const { unmount } = renderApp('/grow/quran/plan');
    expect(await screen.findByRole('heading', { name: 'No pages today' })).toBeTruthy();
    unmount();
    server.data = state(plan({ over: true, share: undefined, day_no: 29 }));
    renderApp('/grow/quran/plan');
    expect(await screen.findByText('Your finish day has passed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change the finish day' })).toBeTruthy();
  });

  it('changes the finish day to a later one', async () => {
    const user = userEvent.setup();
    server.data = state(plan());
    renderApp('/grow/quran/plan/change');
    await user.click(await screen.findByRole('radio', { name: /Thursday 18 March.*10 days later/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'change_quran_plan_finish')?.args).toMatchObject({ p_date: '2027-03-18' }));
  });

  it('finished: the dates, and Start another khatm', async () => {
    server.data = state(plan({ finished: true, finished_on: '2027-03-06', starts_on: '2027-02-08', page: 1, left: 0 }));
    renderApp('/grow/quran/plan');
    expect(await screen.findByRole('img', { name: "The Qur'an, finished. Monday 8 February to Saturday 6 March" })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start another khatm' })).toBeTruthy();
  });
});

describe('QURAN-PLAN: the Reviewer\'s points (27 Dec 00:42)', () => {
  it('one page: "Page 139" and "1 page", never "1 pages"', async () => {
    server.data = state(plan({ page: 604, left: 1, from: 604, share: 1, read: 0 }));
    renderApp('/grow/quran/plan');
    expect(await screen.findByRole('heading', { name: 'Page 604' })).toBeTruthy();
    expect(screen.getByText(/^1 page · 0 read/)).toBeTruthy();
    expect(screen.getByText(/^1 page left/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b1 pages\b/);
  });

  it('fewer than five pages after the prayers: the rows name the prayer each comes after', async () => {
    server.data = state(plan({ split: true, share: 2, read: 0, parts: [{ n: 1, from: 134, to: 134, pages: 1, read: 0, prayer: 'fajr' }, { n: 2, from: 135, to: 135, pages: 1, read: 0, prayer: 'maghrib' }] }));
    renderApp('/grow/quran/plan');
    expect(await screen.findByText('After Maghrib')).toBeTruthy();
    expect(screen.getByText('Page 135')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Read after Fajr: page 139' })).toBeTruthy();
  });

  it('all five parts read: "Today\'s pages are read" takes the button\'s place', async () => {
    const parts = [1, 2, 3, 4, 5].map((n) => ({ n, from: 133 + n, to: 133 + n, pages: 1, read: 1 }));
    server.data = state(plan({ split: true, share: 5, read: 5, parts }));
    renderApp('/grow/quran/plan');
    expect(await screen.findByText("Today's pages are read")).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Read after/ })).toBeNull();
  });

  it('an empty or impossible date says so, shows no number, and keeps Start off', async () => {
    const user = userEvent.setup();
    renderApp('/grow/quran/plan');
    await user.click(await screen.findByRole('radio', { name: /By a date/ }));
    const field = screen.getByLabelText('Finish by');
    await user.clear(field);
    expect(screen.getByRole('radio', { name: /By a date.*Choose a day/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN/);
    expect((screen.getByRole('button', { name: 'Start today' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(field, '2031-01-01');
    expect(screen.getByRole('radio', { name: /Choose a day within two years/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start today' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Stop with no connection says so', async () => {
    const user = userEvent.setup();
    server.data = state(plan());
    server.fail = 'stop_quran_plan';
    renderApp('/grow/quran/plan');
    await user.click(await screen.findByRole('button', { name: 'Stop this plan' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That didn’t save. Check your connection and try again.');
  });

  it('"Start today" on a waiting plan is one call', async () => {
    const user = userEvent.setup();
    server.data = state(plan({ waiting: true, day_no: undefined, share: 17, read: undefined }));
    renderApp('/grow/quran/plan');
    await user.click(await screen.findByRole('button', { name: 'Start today' }));
    await waitFor(() => expect(server.calls.map((c) => c.name)).toContain('start_quran_plan_today'));
    expect(server.calls.map((c) => c.name)).not.toContain('stop_quran_plan');
  });

  it('left open past midnight: coming back into view fetches the numbers again', async () => {
    server.data = state(plan());
    renderApp('/grow/quran/plan');
    await screen.findByText('Day 1 of 29');
    const before = server.calls.filter((c) => c.name === 'my_quran_plan').length;
    server.data = state(plan({ day_no: 2, read: 0 }));
    await new Promise((r) => setTimeout(r, 5));
    window.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('Day 2 of 29')).toBeTruthy();
    expect(server.calls.filter((c) => c.name === 'my_quran_plan').length).toBeGreaterThan(before);
  });

  it('an action to tick is optional, with None chosen, and only their own Qur\'an actions', async () => {
    const user = userEvent.setup();
    server.data = { ...state(null), actions: [{ series: 's1', title: "Read 2 pages of Qur'an" }] };
    renderApp('/grow/quran/plan');
    const choice = await screen.findByRole('combobox', { name: /Tick an action when today's pages are read/ });
    expect((choice as HTMLSelectElement).value).toBe('');
    await user.selectOptions(choice, 's1');
    await user.click(screen.getByRole('button', { name: 'Start on 1 Ramadan' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'start_quran_plan')?.args).toMatchObject({ p_action: 's1' }));
  });
});

describe('REPLAN: after missed days, the choices and where each leads, before anything is applied', () => {
  const behind = (over: Partial<QuranPlan> = {}, day = '2027-02-11'): QuranPlanState => ({ ...state(plan({ page: 125, left: 480, day_no: 4, from: 125, share: 19, read: 0, ...over })), day, left: over.left ?? 480 });
  beforeEach(() => { localStorage.clear(); });

  it('works out both: 19 a day still by 8 March, or their own 17 and finished on 11 March, 3 days after Ramadan', () => {
    expect(replanChoices(behind())).toEqual({ spread: { pages: 19, by: '2027-03-08' }, keep: { pages: 17, by: '2027-03-11', afterRamadan: 3 } });
  });
  it('only when it matters: one page a day more keeps the single line', () => {
    expect(replanChoices(behind({ page: 151, left: 454, share: 18 }))).toBeNull();
  });
  it('a plan by a date has no Ramadan to land after', () => {
    const date = behind({ finish: 'date', last_day: '2027-03-26', left: 305, page: 300, share: 20, planned: 18 }, '2027-03-11');
    expect(replanChoices(date)).toEqual({ spread: { pages: 20, by: '2027-03-26' }, keep: { pages: 18, by: '2027-03-27', afterRamadan: 0 } });
  });
  it('nothing to choose: pages a day not grown, an excused day, a finish day passed, finished, or their pages already fit', () => {
    expect(replanChoices(behind({ share: 17 }))).toBeNull();
    expect(replanChoices(behind({ share: 18 }))).toBeNull();
    expect(replanChoices(behind({ excused: true }))).toBeNull();
    expect(replanChoices(behind({ over: true }))).toBeNull();
    expect(replanChoices(behind({ finished: true }))).toBeNull();
    expect(replanChoices(behind({}, '2027-01-07'))).toBeNull();
    expect(replanChoices({ ...behind(), plan: null })).toBeNull();
  });
  it('a little left that their own pages finish in time is no choice at all', () => {
    expect(replanChoices(behind({ left: 1, share: 2, planned: 1 }))).toBeNull();
    expect(replanChoices(behind({ left: 40, share: 19, planned: 17 }))).toBeNull();
  });

  it('shows the three choices, without a second Change the finish day; Spread changes nothing and closes the card', async () => {
    const user = userEvent.setup();
    server.data = behind();
    const { unmount } = renderApp('/grow/quran/plan');
    expect(await screen.findByRole('button', { name: /Spread the pages.*19 pages a day, still by Monday 8 March/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Keep my pages.*17 pages a day, finished by Thursday 11 March/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Choose another day/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change the finish day' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/behind|late|missed/i);
    await user.click(screen.getByRole('button', { name: /Spread the pages/ }));
    expect(server.calls.filter((c) => c.name !== 'my_quran_plan')).toEqual([]);
    expect(screen.getByRole('region', { name: 'Only you see this' }).textContent).toBe('i19 pages a day, still by Monday 8 March. Only you see this.');
    expect(screen.getByRole('button', { name: 'Change the finish day' })).toBeTruthy(); // back once the choices close
    unmount();
    renderApp('/grow/quran/plan');
    expect(await screen.findByRole('region', { name: 'Only you see this' })).toBeTruthy(); // stays closed on this device
  });

  it('Keep my pages confirms right under itself, says it lands after Ramadan, and sets that day only once they confirm', async () => {
    const user = userEvent.setup();
    server.data = behind();
    renderApp('/grow/quran/plan');
    const keepButton = await screen.findByRole('button', { name: /Keep my pages/ });
    await user.click(keepButton);
    expect(server.calls.filter((c) => c.name === 'change_quran_plan_finish')).toEqual([]);
    expect(keepButton.nextElementSibling?.hasAttribute('data-keep-confirm')).toBe(true);
    expect(screen.getByText(/This finishes 3 days after Ramadan, as it's expected now\./)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Set this day' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'change_quran_plan_finish')?.args).toMatchObject({ p_date: '2027-03-11' }));
  });
});
