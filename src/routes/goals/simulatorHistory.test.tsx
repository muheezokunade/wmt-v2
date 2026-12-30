import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: () => db }));
const drawn = vi.hoisted(() => ({ cards: [] as unknown[] }));
vi.mock('../../components/ShareCardLoader', () => ({ ShareCardLoader: ({ source }: { source: unknown }) => { drawn.cards.push(source); return <p>The card</p>; } }));

import { Component as Preview } from '../dev/SimulatorHistoryPreview';
import type { Projection } from '../../lib/simulator/projection';

const line = (id: string, asOf = '2027-01-02'): Projection => ({
  v: 1, key: `goal:${id}`, goal: { id, title: 'Read more', pillar: 'learning' }, activity: 'general', unit: 'pages', asOf, recorded: { amount: 10, from: '2027-01-01' }, date: '2027-12-31',
  projected: 1452.123, ifAll: 1815, basis: 'own', rate: 0.8, perWeek: 35, counts: [{ series: 's1', title: 'Read', amount: 5, schedule: { kind: 'daily' } }], capped: false,
});

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); db.rpc.mockReset(); db.from.mockReset(); drawn.cards = []; window.history.replaceState(null, '', '/'); });

describe('GOAL-SIM 3: "Where you’re heading"', () => {
  const show = () => render(<MemoryRouter><Preview /></MemoryRouter>);
  it('says each goal’s two numbers and one line of why, the same look up or down', () => {
    show();
    const items = within(screen.getByRole('region', { name: 'Where you’re heading' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'Read moreAt the start of January you were heading for about 6 books by the end of the year.Now it’s about 9 books.You changed the amount from 5 pages to 8.',
      'Learn to codeAt the start of January you were heading for about 143 hours by the end of the year.Now it’s about 91 hours.You’ve been keeping it about 5 days in 10.',
      'Walk after AsrAt the start of January you were heading for about 250 walks by the end of the year.Now it’s about 229 walks.This number moves as the year goes on.',
      'Read Qur’anAt the start of January you were heading for about 584 pages by the end of the year.Now it’s about 728 pages.You’ve been keeping it every time.',
      'Save for a laptopWe’ll compare from next month.',
    ]);
  });
  it('says it once when there’s nothing to compare yet', () => {
    window.history.replaceState(null, '', '/?none');
    show();
    expect(screen.getAllByText('We’ll compare from next month.')).toHaveLength(1);
  });
});

describe('GOAL-SIM 3: the share card', () => {
  it('starts with faith, money and health unticked, makes a card of only what’s ticked, and opens nothing by itself', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Preview /></MemoryRouter>);
    expect(drawn.cards).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Share where I’m heading' }));
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
    expect(boxes.map((b) => [b.closest('label')!.textContent, b.checked])).toEqual([
      ['Read moreabout 9 books', true], ['Learn to codeabout 91 hours', true], ['Walk after Asrabout 229 walks', false], ['Read Qur’anabout 728 pages', false], ['Save for a laptopabout ₦230,000', false]]);
    expect(drawn.cards).toHaveLength(0);
    await user.click(boxes[1]!);
    await user.click(screen.getByRole('button', { name: 'Make my card' }));
    expect(drawn.cards.at(-1)).toMatchObject({ visual: { kind: 'lines', lines: ['Read more: about 9 books'] } });
  });
  it('makes no card with nothing ticked', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Preview /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Share where I’m heading' }));
    for (const box of screen.getAllByRole('checkbox') as HTMLInputElement[]) if (box.checked) await user.click(box);
    expect((screen.getByRole('button', { name: 'Make my card' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('GOAL-SIM 3: keeping where a goal is heading', () => {
  async function open(on: [string, string, string], lines: Projection[]) {
    vi.stubEnv('VITE_GOAL_SIMULATOR', on[0]); vi.stubEnv('VITE_GOAL_SIMULATOR_2', on[1]); vi.stubEnv('VITE_GOAL_SIMULATOR_3', on[2]);
    vi.resetModules();
    const { useKeepSnapshots, useSnapshots } = await import('../../lib/goalSnapshots');
    function Screen() { useSnapshots('space', 'me', '2027-01-01'); useKeepSnapshots('space', 'me', lines, '2027-01-02'); return null; }
    const view = <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Screen /></QueryClientProvider>;
    const { rerender } = render(view);
    await new Promise((r) => setTimeout(r, 0));
    rerender(view);
    await new Promise((r) => setTimeout(r, 0));
  }
  const chain = () => { const q = { select: () => q, eq: () => q, then: (ok: (v: unknown) => void) => ok({ data: [], error: null }) }; return q; };
  it.each([['', '', ''], ['true', 'true', ''], ['true', '', 'true'], ['', 'true', 'true']] as [string, string, string][])('neither reads nor writes unless all three switches are on (%s, %s, %s)', async (...on) => {
    await open(on, [line('g1')]);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.from).not.toHaveBeenCalled();
  });
  it('sends this day’s once, without titles, and nothing for a look back on another day', async () => {
    db.rpc.mockResolvedValue({ data: 1, error: null });
    db.from.mockImplementation(chain);
    await open(['true', 'true', 'true'], [line('g1'), line('g2', '2026-12-31')]);
    expect(db.rpc.mock.calls).toEqual([['keep_goal_snapshots', { p_space: 'space', p_rows: [{ goal: 'g1', until: '2027-12-31', recorded: 10, from: '2027-01-01', projected: 1452.12, activity: 'general',
      basis: 'own', rate: 0.8, per_week: 35, each: 5, series: ['s1'], engine: 1 }] }]]);
    expect(db.from).toHaveBeenCalledWith('goal_snapshots');
  });
  it('is quiet when it can’t be kept', async () => {
    db.rpc.mockResolvedValue({ data: null, error: new Error('down') });
    db.from.mockImplementation(chain);
    await open(['true', 'true', 'true'], [line('g1')]);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
});
