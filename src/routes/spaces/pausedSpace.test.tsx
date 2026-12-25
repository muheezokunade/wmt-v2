// UX audit N-147 and N-148: a paused group names who to ask; a closed one leads on.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MySpace } from '../../lib/spaces';
import { PausedSpace } from './PausedSpace';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/supabase')>()), supabase: () => ({ rpc }) }));

const wmt: MySpace = { id: 's-2', slug: 'wmt', name: 'We Move Tomorrow', role: 'member', status: 'active' };
function show(status: 'suspended' | 'archived', runs: string | null = 'Aisha', others: MySpace[] = [], role: MySpace['role'] = 'member', byOwner = false) {
  const onRefresh = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(['who-runs', 's-1'], runs);
  client.setQueryData(['closed-by-owner', 's-1'], byOwner);
  client.setQueryData(['why-paused', 's-1'], 'Checking a report.');
  render(
    <QueryClientProvider client={client}><MemoryRouter>
      <PausedSpace space={{ id: 's-1', slug: 'sample', name: 'Sample Circle', role, status }} others={others} onRefresh={onRefresh} />
    </MemoryRouter></QueryClientProvider>,
  );
  return onRefresh;
}

describe('a paused or closed group', () => {
  it('paused: names who runs it, and says what its button does', () => {
    show('suspended');
    expect(screen.getByText('For the reason, ask Aisha, who runs it. If you can’t reach them, message WMT.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Contact WMT' }).getAttribute('href')).toBe('/contact');
    expect(screen.getByRole('button', { name: 'See if it’s open' })).toBeTruthy();
  });
  it('paused: still reads well when the name isn’t known', () => {
    show('suspended', null);
    expect(screen.getByText('For the reason, ask the person who runs it. If you can’t reach them, message WMT.')).toBeTruthy();
  });
  it('paused, for its owner: why, and WMT first', () => {
    show('suspended', null, [wmt], 'owner');
    expect(screen.getByText(/WMT paused your group\. The reason: Checking a report\. If you have a question/)).toBeTruthy();
    const actions = [...document.querySelectorAll('main a, main button')].map((x) => x.textContent);
    expect(actions).toEqual(['Contact WMT', 'Go to the main WMT group', 'See if it’s open', 'Sign out', 'Delete my account']);
  });
  it('closed by its owner: they open it again from here, and WMT isn’t blamed for it', async () => {
    const refresh = show('suspended', null, [wmt], 'owner', true);
    expect(screen.getByRole('heading', { name: 'Sample Circle is closed for now' })).toBeTruthy();
    expect(screen.queryByText(/WMT paused/)).toBeNull();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'paused_by_wmt' } });
    await userEvent.click(screen.getByRole('button', { name: 'Open it again' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/only WMT can open it/);
    expect(refresh).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await userEvent.click(screen.getByRole('button', { name: 'Open it again' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenLastCalledWith('reopen_space', { p_space: 's-1' });
  });
  it('closed by its owner, for a member: their record is kept, and only the owner can open it', () => {
    show('suspended', 'Aisha', [wmt], 'member', true);
    expect(screen.getByText(/Your record is kept/)).toBeTruthy();
    expect(screen.getByText('If you have a question, ask Aisha, who runs it. If you can’t reach them, message WMT.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open it again' })).toBeNull();
  });
  it('closed: leads to WMT 2027 and to WMT itself', () => {
    show('archived');
    expect(screen.getByRole('heading', { name: 'Sample Circle has closed' })).toBeTruthy();
    expect(screen.getByText(/you won’t be charged for it again\. If you’d like to know why it closed/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join WMT 2027' }).getAttribute('href')).toBe('/join/2027');
    expect(screen.getByRole('link', { name: 'Contact WMT' }).getAttribute('href')).toBe('/contact');
  });
  it('closed: someone already in WMT opens it instead of joining', () => {
    show('archived', null, [wmt]);
    expect(screen.getByRole('button', { name: 'Go to the main WMT group' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Join WMT 2027' })).toBeNull();
  });
  it('in several open groups: only the main WMT group is the filled button, and it comes first', () => {
    show('archived', null, [{ ...wmt, id: 's-3', slug: 'book', name: 'Book Circle' }, wmt]);
    const buttons = [...document.querySelectorAll('main a, main button')].filter((x) => /Go to|Open /.test(x.textContent ?? ''));
    expect(buttons.map((x) => [x.textContent, x.className.includes('glassButton')])).toEqual([['Go to the main WMT group', false], ['Open Book Circle', true]]);
  });
});
