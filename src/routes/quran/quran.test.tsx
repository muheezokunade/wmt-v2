import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { juzAt, revisionBank, type QuranWrite } from '../../lib/quran';
import { CircleChecks } from './Circle';
import { QuranPersonal } from './Personal';
import { QuranRevision } from './Revision';

afterEach(cleanup);

describe('Qur’an practice', () => {
  it('uses the Medina page boundaries and separates recent from older revision', () => {
    expect(juzAt(120)).toBe(6);
    expect(juzAt(121)).toBe(7);
    const log = { day: '2026-11-10', units: 4, unit: 'ayat', portion: 'Al-Mulk 1–4', firmness: 2 };
    const portions = revisionBank([
      { ...log, id: 'old', revises: null },
      { ...log, id: 'still-old', revises: null },
      { ...log, id: 'revision', day: '2026-12-01', revises: 'old', firmness: 4 },
    ], '2026-12-03');
    expect(portions.recent.map(({ id, lastFirmness }) => [id, lastFirmness])).toEqual([['old', 4]]);
    expect(portions.recent[0]?.due).toBe('2026-12-04');
    expect(portions.older.map(({ id }) => id)).toEqual(['still-old']);
  });

  it('opens the in-app reader and submits the manual daily total', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><QuranPersonal save={save} revisionTo="/grow/quran/revision" progress={{
      today: '2026-12-03', start_page: 120, page: 134, month_pages: 14, monthly_goal: 60, today_pages: 2,
      focus: 'Al-Mulk', unit: 'ayat', target: 30, memorised: 12, streak: 4,
    }} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Open the Mushaf' }).getAttribute('href')).toBe('/grow/quran/read');
    // UX-GROW (Qur'an home board): where she is, the month against her goal, and the focus with its next verse.
    expect(screen.getByText("Surah Al-An'am · 14 of 60 pages this month")).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Surah Al-Mulk' })).toBeTruthy();
    expect(screen.getByText('12 of 30 verses · 4 days in a row')).toBeTruthy();
    expect(screen.getByRole('img', { name: '40% memorised' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Practise verse 13' }).getAttribute('href')).toMatch(/^\/grow\/quran\/memorise/);
    expect(screen.getByText('60 pages a month · Al-Mulk')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Log pages read elsewhere' }));
    const pages = screen.getByLabelText('Pages read today');
    await user.clear(pages);
    await user.type(pages, '5');
    await user.click(screen.getByRole('button', { name: 'Save pages' }));
    expect(save).toHaveBeenCalledWith('log_quran_pages', { p_pages: 5 });
  });
});

it('shows the place by its page and lists bookmarks by surah and verse, never codes (UX-GROW, N-72)', () => {
  render(<MemoryRouter><QuranPersonal save={async () => undefined} revisionTo="/grow/quran/revision" progress={{
    today: '2026-12-03', start_page: 1, page: 11, month_pages: 10, monthly_goal: 60, today_pages: 0,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0,
  }} place={{ reader_page: 597, reader_ayah: '2:71', reader_bookmarks: { '2:255': 42, '2:71': 11 } }} /></MemoryRouter>);
  // Where the Mushaf was last open, said apart from the khatm: "2 of 604" beside "Continue from page 597" read as a mistake (Muheez).
  const open = screen.getByRole('link', { name: 'Open the Mushaf' });
  expect(open.getAttribute('href')).toBe('/grow/quran/read');
  expect(document.getElementById(open.getAttribute('aria-describedby') ?? '')?.textContent).toBe('You were last on page 597');
  expect(screen.queryByText(/Continue from page/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Al-Baqarah, verse 255 · page 42' }).getAttribute('href'))
    .toBe('/grow/quran/read?bookmark=2%3A255');
  expect(screen.queryByText(/\b\d+:\d+\b/)).toBeNull();
});


const progress = { today: '2026-12-22', start_page: 1, page: 11, month_pages: 10, monthly_goal: 60, today_pages: 0,
  focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 };
const memorised = { day: '2026-12-01', units: 3, unit: 'ayat', firmness: 3, revises: null };

it('N-64: Revision starts with the longest overdue portion, and logs one the Mushaf can’t open where it stands', async () => {
  const user = userEvent.setup();
  const save = vi.fn(async () => undefined);
  render(<MemoryRouter><QuranRevision progress={progress} user="me" save={save} logs={[
    { ...memorised, id: 'a', portion: 'Al-Mulk 10–12' }, { ...memorised, id: 'b', portion: 'The first half', day: '2026-11-20' },
    { ...memorised, id: 'c', portion: 'Al-Mulk 1–9', day: '2026-12-22' },
  ]} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: /Al-Mulk 10–12.*Strength 3 of 5.*Due today/ }).getAttribute('href'))
    .toBe('/grow/quran/memorise?portion=67%3A10-12&from=revision&log=a');
  expect(screen.getByRole('link', { name: /Al-Mulk 1–9.*Next 23 Dec/ })).toBeTruthy();
  expect(screen.queryByLabelText('Portion revised')).toBeNull(); // no standing form
  await user.click(screen.getByRole('button', { name: 'Start with The first half' }));
  const sheet = within(screen.getByRole('dialog', { name: 'The first half' }));
  expect(sheet.getByRole('button', { name: 'Log revision' })).toHaveProperty('disabled', true);
  await user.click(sheet.getByRole('radio', { name: 'Firm' }));
  await user.click(sheet.getByRole('button', { name: 'Log revision' }));
  expect(save).toHaveBeenCalledWith('log_quran_hifdh', { p_id: expect.any(String) as string, p_revises: 'b', p_day: '2026-12-22', p_firmness: 4, p_portion: '', p_units: 1, p_unit: 'ayat' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe('Revision logged: The first half.');
});

it('N-71: an empty Revision says so once, and lets them log what they’ve memorised there', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><QuranRevision progress={progress} user="me" save={vi.fn()} logs={[]} /></MemoryRouter>);
  expect(screen.getByText('Nothing to revise yet')).toBeTruthy();
  expect(screen.queryByText(/caught up|No portions/)).toBeNull();
  expect(screen.queryByText('Recent revision')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Log memorisation' }));
  expect(within(screen.getByRole('dialog', { name: 'Log memorisation' })).getByLabelText('Portion memorised')).toBeTruthy();
});

it('N-73: a waiting recitation says what to do and opens the portion', () => {
  render(<MemoryRouter><CircleChecks user="me" save={vi.fn()} circle={{ id: 'c', name: 'Circle', goal: '', role: 'checker' }} details={{
    members: [{ user_id: 'y', first_name: 'Yusuf', member_status: 'active', member_role: 'member', pages: 0, goal_done: false }],
    checks: [{ id: 'k', member_id: 'y', checker_id: 'me', portion: 'Al-Mulk 10–12', rating: null, feedback: null, revision_due_on: null }], meetings: [], notes: [],
  }} /></MemoryRouter>);
  expect(screen.getByText('Listen to Yusuf recite this portion, then rate it.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open Al-Mulk 10–12' }).getAttribute('href')).toMatch(/^\/grow\/quran\/read\?page=56\d&from=check&circle=c$/);
});

it('a portion a checker asked for counts as due, even when it was never logged as memorised', () => {
  const check = { member_id: 'me', checker_id: 'y', portion: 'Al-Mulk 1–5', rating: 1, feedback: null };
  const view = (revision_due_on: string) => <MemoryRouter><QuranRevision progress={progress} user="me" save={vi.fn()} logs={[]}
    checks={[{ ...check, id: 'k', revision_due_on }]} /></MemoryRouter>;
  const { rerender } = render(view('2026-12-21'));
  const hero = () => screen.getByText('Today’s revision').closest('[data-tint], section, div')!.parentElement!.textContent;
  expect(screen.queryByText('Nothing due today')).toBeNull();
  expect(hero()).toContain('1 portion');
  expect(screen.getByRole('link', { name: 'Start with Al-Mulk 1–5' }).getAttribute('href')).toContain('/grow/quran/memorise?portion=67%3A1-5');
  rerender(view('2026-12-25'));
  expect(screen.getByText('Nothing due today')).toBeTruthy();
  expect(screen.getByText('Next on 25 Dec.')).toBeTruthy();
});

describe('Qur’an home: the Reviewer’s changes (#712)', () => {
  const base = {
    today: '2026-12-03', start_page: 120, page: 134, month_pages: 14, monthly_goal: 60, today_pages: 2,
    focus: 'Al-Mulk', unit: 'ayat', target: 30, memorised: 12, streak: 1,
  };

  it('says a streak only from 2 days in a row', () => {
    const { unmount } = render(<MemoryRouter><QuranPersonal save={vi.fn()} revisionTo="/r" progress={base} /></MemoryRouter>);
    expect(screen.getByText('12 of 30 verses')).toBeTruthy();
    unmount();
    render(<MemoryRouter><QuranPersonal save={vi.fn()} revisionTo="/r" progress={{ ...base, streak: 2 }} /></MemoryRouter>);
    expect(screen.getByText('12 of 30 verses · 2 days in a row')).toBeTruthy();
  });

  it('Goals tells a screen reader whether its form is open, and what it opens', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><QuranPersonal save={vi.fn()} revisionTo="/r" progress={base} /></MemoryRouter>);
    const goals = screen.getByRole('button', { name: /^Goals/ });
    expect(goals.getAttribute('aria-expanded')).toBe('false');
    expect(goals.getAttribute('aria-controls')).toBe('quran-goals-form');
    await user.click(goals);
    expect(goals.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('quran-goals-form')).toBeTruthy();
  });

  it('Revision keeps its arrow beside DUE', () => {
    render(<MemoryRouter><QuranPersonal save={vi.fn()} revisionTo="/r" progress={base}
      logs={[{ id: 'p', day: '2026-11-01', portion: 'Al-Mulk 1–9', unit: 'ayat', units: 9, firmness: 3, revises: null }]} /></MemoryRouter>);
    const revision = screen.getByRole('link', { name: /^Revision/ });
    expect(within(revision).getByText('DUE')).toBeTruthy();
    expect(revision.querySelector('svg')).toBeTruthy();
  });
});

describe('PAGES-READ: pages read on without "Done reading"', () => {
  const at = (page: number, reader_page: number | null, save: QuranWrite = async () => undefined) => render(<MemoryRouter>
    <QuranPersonal save={save} revisionTo="/r" progress={{ ...progress, page }} place={{ reader_page, reader_ayah: null, reader_bookmarks: {} }} />
  </MemoryRouter>);

  it('offers to count them in one tap, from where the khatm stopped', async () => {
    const save = vi.fn(async () => undefined);
    at(3, 17, save);
    expect(screen.getByRole('heading', { name: '14 pages aren’t counted yet' })).toBeTruthy();
    expect(screen.getByText(/Did you read pages 3 to 16\?/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, count 14 pages' }));
    expect(save).toHaveBeenCalledWith('complete_quran_reading', { p_session: expect.any(String), p_day: progress.today, p_start: 3, p_before: 0, p_pages: 14 });
  });
  it('or to go back to where the khatm is, counting nothing', async () => {
    const save = vi.fn(async () => undefined);
    at(3, 4, save);
    expect(screen.getByRole('heading', { name: '1 page isn’t counted yet' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'No, go back to page 3' }));
    expect(save).toHaveBeenCalledWith('save_quran_reader_place', { p_page: 3, p_ayah: null });
  });
  it.each([[3, 3], [3, 1], [3, null], [3, 24], [3, 562]])('offers nothing for a khatm at %s and a place at %s', (page, place) => {
    at(page, place);
    expect(screen.queryByText(/counted yet/)).toBeNull();
  });
});
