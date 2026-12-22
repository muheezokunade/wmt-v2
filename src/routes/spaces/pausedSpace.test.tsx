// UX audit N-147 and N-148: a paused group names who to ask; a closed one leads on.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { MySpace } from '../../lib/spaces';
import { PausedSpace } from './PausedSpace';

const wmt: MySpace = { id: 's-2', slug: 'wmt', name: 'We Move Tomorrow', role: 'member', status: 'active' };
function show(status: 'suspended' | 'archived', runs: string | null = 'Aisha', others: MySpace[] = [], role: MySpace['role'] = 'member') {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(['who-runs', 's-1'], runs);
  client.setQueryData(['why-paused', 's-1'], 'Checking a report.');
  render(
    <QueryClientProvider client={client}><MemoryRouter>
      <PausedSpace space={{ id: 's-1', slug: 'sample', name: 'Sample Circle', role, status }} others={others} onRefresh={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  );
}

describe('a paused or closed group', () => {
  it('paused: names who runs it, and says what its button does', () => {
    show('suspended');
    expect(screen.getByText('For the reason, ask Aisha, who runs it.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See if it’s open' })).toBeTruthy();
  });
  it('paused: still reads well when the name isn’t known', () => {
    show('suspended', null);
    expect(screen.getByText('For the reason, ask the person who runs it.')).toBeTruthy();
  });
  it('paused, for its owner: why, and WMT first', () => {
    show('suspended', null, [wmt], 'owner');
    expect(screen.getByText(/WMT paused your group\. The reason: Checking a report\. If you have a question/)).toBeTruthy();
    const actions = [...document.querySelectorAll('main a, main button')].map((x) => x.textContent);
    expect(actions).toEqual(['Contact WMT', 'Go to the main WMT group', 'See if it’s open', 'Sign out', 'Delete my account']);
  });
  it('closed: leads to WMT 2027 and to WMT itself', () => {
    show('archived');
    expect(screen.getByRole('heading', { name: 'Sample Circle has closed' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join WMT 2027' }).getAttribute('href')).toBe('/join/2027');
    expect(screen.getByRole('link', { name: 'Contact WMT' }).getAttribute('href')).toBe('/contact');
  });
  it('closed: someone already in WMT opens it instead of joining', () => {
    show('archived', null, [wmt]);
    expect(screen.getByRole('button', { name: 'Go to the main WMT group' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Join WMT 2027' })).toBeNull();
  });
});
